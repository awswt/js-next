import { useEffect, useState, type ComponentType } from 'react';
import { Backpack, BookMarked, BookOpen, Sparkles, Swords, UsersRound, Wifi, Wrench, type LucideIcon } from 'lucide-react';
import { useUiStore } from '../../stores/ui-store';
import { phase5Api } from '../../net/phase5-api';
import { P5Chip, P5Shell } from '../phase5/kit';

export interface MoreMenuEntry {
  modal: 'recruit' | 'roster' | 'equipment' | 'growth' | 'arena' | 'pvp' | 'social' | 'gm';
  title: string;
  description: string;
  icon: LucideIcon;
  tone: string;
  iconColor: string;
}

export const MORE_MENU: readonly MoreMenuEntry[] = [
  {
    modal: 'recruit',
    title: '聚贤馆',
    description: '单抽十连 · 广纳名将',
    icon: Sparkles,
    tone: 'from-amber-500/22 via-amber-900/20 to-ink-950/90 border-gold-300/35',
    iconColor: 'text-gold-200',
  },
  {
    modal: 'roster',
    title: '将谱图鉴',
    description: '全量395将 · 升星突破',
    icon: BookOpen,
    tone: 'from-sky-500/22 via-indigo-950/30 to-ink-950/90 border-sky-300/30',
    iconColor: 'text-sky-200',
  },
  {
    modal: 'equipment',
    title: '神兵行囊',
    description: '装备强化 · 词条洗练',
    icon: Backpack,
    tone: 'from-violet-500/22 via-purple-950/30 to-ink-950/90 border-violet-300/30',
    iconColor: 'text-violet-200',
  },
  {
    modal: 'growth',
    title: '星灵科技',
    description: '星座护符 · 灵兽研习',
    icon: BookMarked,
    tone: 'from-emerald-500/22 via-teal-950/30 to-ink-950/90 border-jade-300/30',
    iconColor: 'text-jade-300',
  },
  {
    modal: 'arena',
    title: '神将榜',
    description: '演武排名 · 争锋夺魁',
    icon: Swords,
    tone: 'from-rose-500/22 via-red-950/30 to-ink-950/90 border-rose-300/30',
    iconColor: 'text-rose-200',
  },
  {
    modal: 'pvp',
    title: '实时对决',
    description: '在线匹配 · 巅峰斗阵',
    icon: Wifi,
    tone: 'from-cyan-500/22 via-sky-950/30 to-ink-950/90 border-cyan-300/30',
    iconColor: 'text-cyan-200',
  },
  {
    modal: 'social',
    title: '仙城日常',
    description: '签到福利 · 秘宝押镖',
    icon: UsersRound,
    tone: 'from-lime-500/22 via-emerald-950/30 to-ink-950/90 border-emerald-300/30',
    iconColor: 'text-emerald-200',
  },
  {
    modal: 'gm',
    title: '天机阁',
    description: '存档管理 · 调试工具',
    icon: Wrench,
    tone: 'from-slate-400/20 via-slate-900/40 to-ink-950/90 border-slate-300/25',
    iconColor: 'text-slate-200',
  },
];

export function MorePanel({ onNavigate }: { onNavigate?: (modal: MoreMenuEntry['modal']) => void }) {
  const onClose = useUiStore.getState().closeModal;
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

  return (
    <P5Shell
      title="仙城玩法"
      onClose={onClose}
      headerRight={openCount !== null && openCount > 0 ? <P5Chip tone="warn">{openCount} 项福利可领</P5Chip> : null}
    >
      <div className="grid h-full min-h-[240px] grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-2.5">
        {MORE_MENU.map((entry) => {
          const Icon: ComponentType<{ size?: number; className?: string }> = entry.icon;
          const hasBadge = entry.modal === 'social' && openCount !== null && openCount > 0;
          return (
            <button
              key={entry.modal}
              type="button"
              onClick={() => go(entry.modal)}
              className={`group relative flex flex-col justify-center gap-2 overflow-hidden rounded-xl border bg-gradient-to-br p-3 text-left transition-[transform,border-color] duration-150 hover:border-gold-200/70 active:scale-[0.97] sm:p-3.5 ${entry.tone}`}
              data-testid={`more-entry-${entry.modal}`}
            >
              <div className="flex items-center justify-between">
                <div className={`flex h-9 w-9 items-center justify-center rounded-lg border border-white/15 bg-ink-950/80 sm:h-10 sm:w-10 ${entry.iconColor}`}>
                  <Icon size={18} className="transition-transform duration-150 group-hover:scale-110" />
                </div>
                {hasBadge ? (
                  <span className="rounded-full bg-rose-500 px-1.5 py-0.5 text-[9px] font-bold text-white">
                    {openCount}
                  </span>
                ) : null}
              </div>
              <div>
                <div className="font-display text-sm font-bold tracking-wide text-mist-100 sm:text-base">
                  {entry.title}
                </div>
                <div className="mt-0.5 truncate text-[10px] text-mist-300/85 sm:text-xs">
                  {entry.description}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </P5Shell>
  );
}
