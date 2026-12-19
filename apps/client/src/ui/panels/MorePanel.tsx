import { useEffect, useState, type ComponentType } from 'react';
import { Backpack, BookMarked, BookOpen, Crown, Flame, Lock, Sparkles, Swords, UsersRound, Wifi, Wrench, type LucideIcon } from 'lucide-react';
import { usePlayerStore } from '../../stores/player-store';
import { useUiStore } from '../../stores/ui-store';
import { phase5Api } from '../../net/phase5-api';
import FEATURE_UNLOCKS_RAW from '../../config/feature-unlocks.generated.json';
import { P5Chip, P5Shell } from '../phase5/kit';

export interface MoreMenuEntry {
  modal: 'recruit' | 'roster' | 'equipment' | 'growth' | 'artifact-gem' | 'p7-pve-towers' | 'arena' | 'pvp' | 'social' | 'gm';
  title: string;
  description: string;
  unlockLevel: number;
  icon: LucideIcon;
  tone: string;
  iconColor: string;
}

export const MORE_MENU: readonly MoreMenuEntry[] = [
  {
    modal: 'recruit',
    title: '聚贤馆',
    description: '单抽十连 · 广纳名将',
    unlockLevel: 1,
    icon: Sparkles,
    tone: 'from-amber-500/22 via-amber-900/20 to-ink-950/90 border-gold-300/35',
    iconColor: 'text-gold-200',
  },
  {
    modal: 'roster',
    title: '将谱图鉴',
    description: '全量395将 · 升星突破',
    unlockLevel: 3,
    icon: BookOpen,
    tone: 'from-sky-500/22 via-indigo-950/30 to-ink-950/90 border-sky-300/30',
    iconColor: 'text-sky-200',
  },
  {
    modal: 'equipment',
    title: '神兵行囊',
    description: '装备强化 · 词条洗练',
    unlockLevel: 8,
    icon: Backpack,
    tone: 'from-violet-500/22 via-purple-950/30 to-ink-950/90 border-violet-300/30',
    iconColor: 'text-violet-200',
  },
  {
    modal: 'growth',
    title: '星灵科技',
    description: '星座护符 · 灵兽研习',
    unlockLevel: 4,
    icon: BookMarked,
    tone: 'from-emerald-500/22 via-teal-950/30 to-ink-950/90 border-jade-300/30',
    iconColor: 'text-jade-300',
  },
  {
    modal: 'artifact-gem',
    title: '神器符石',
    description: '神器铸造 · 宝石符文',
    unlockLevel: 1,
    icon: Crown,
    tone: 'from-amber-400/22 via-yellow-950/30 to-ink-950/90 border-gold-300/35',
    iconColor: 'text-gold-200',
  },
  {
    modal: 'p7-pve-towers',
    title: '通天降魔',
    description: '通天塔 · 封魔 · 试炼',
    unlockLevel: 1,
    icon: Flame,
    tone: 'from-orange-500/22 via-rose-950/30 to-ink-950/90 border-orange-300/35',
    iconColor: 'text-orange-200',
  },
  {
    modal: 'arena',
    title: '神将榜',
    description: '演武排名 · 争锋夺魁',
    unlockLevel: 13,
    icon: Swords,
    tone: 'from-rose-500/22 via-red-950/30 to-ink-950/90 border-rose-300/30',
    iconColor: 'text-rose-200',
  },
  {
    modal: 'pvp',
    title: '实时对决',
    description: '在线匹配 · 巅峰斗阵',
    unlockLevel: 18,
    icon: Wifi,
    tone: 'from-cyan-500/22 via-sky-950/30 to-ink-950/90 border-cyan-300/30',
    iconColor: 'text-cyan-200',
  },
  {
    modal: 'social',
    title: '仙城日常',
    description: '签到福利 · 秘宝押镖',
    unlockLevel: 12,
    icon: UsersRound,
    tone: 'from-lime-500/22 via-emerald-950/30 to-ink-950/90 border-emerald-300/30',
    iconColor: 'text-emerald-200',
  },
  {
    modal: 'gm',
    title: '天机阁',
    description: '存档管理 · 调试工具',
    unlockLevel: 1,
    icon: Wrench,
    tone: 'from-slate-400/20 via-slate-900/40 to-ink-950/90 border-slate-300/25',
    iconColor: 'text-slate-200',
  },
];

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
