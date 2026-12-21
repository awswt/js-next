import {
  Backpack,
  BookMarked,
  BookOpen,
  Crown,
  Compass,
  Flame,
  Sparkles,
  Swords,
  UsersRound,
  Wifi,
  Wrench,
  type LucideIcon,
} from 'lucide-react';

export type GameplayModalType =
  | 'recruit'
  | 'roster'
  | 'equipment'
  | 'growth'
  | 'artifact-gem'
  | 'p7-pve-towers'
  | 'adventure'
  | 'arena'
  | 'pvp'
  | 'social'
  | 'gm';

export interface MoreMenuEntry {
  modal: GameplayModalType;
  title: string;
  /** 独立 HUD 悬浮按钮专用 2~3 字极简短名 */
  shortTitle: string;
  description: string;
  unlockLevel: number;
  icon: LucideIcon;
  /** 保留旧版渐变风格字段，兼容 MorePanel 等引用方 */
  tone: string;
  iconColor: string;
  /** 现代独立按钮图标槽底色与描边 */
  iconBg: string;
  /** 每个玩法独立按钮的专属顶缘光条色 */
  accentBar: string;
}

export const MORE_MENU: readonly MoreMenuEntry[] = [
  {
    modal: 'recruit',
    title: '聚贤馆',
    shortTitle: '聚贤',
    description: '单抽十连 · 广纳名将',
    unlockLevel: 1,
    icon: Sparkles,
    tone: 'from-amber-500/22 via-amber-900/20 to-ink-950/90 border-gold-300/35',
    iconColor: 'text-gold-200',
    iconBg: 'bg-amber-400/18 border-gold-300/40',
    accentBar: 'from-amber-300/85 via-gold-200/90 to-amber-400/80',
  },
  {
    modal: 'roster',
    title: '将谱图鉴',
    shortTitle: '图鉴',
    description: '全量395将 · 升星突破',
    unlockLevel: 3,
    icon: BookOpen,
    tone: 'from-sky-500/22 via-indigo-950/30 to-ink-950/90 border-sky-300/30',
    iconColor: 'text-sky-200',
    iconBg: 'bg-sky-400/18 border-sky-300/40',
    accentBar: 'from-sky-300/80 via-indigo-300/85 to-sky-400/80',
  },
  {
    modal: 'equipment',
    title: '神兵行囊',
    shortTitle: '神兵',
    description: '装备强化 · 词条洗练',
    unlockLevel: 8,
    icon: Backpack,
    tone: 'from-violet-500/22 via-purple-950/30 to-ink-950/90 border-violet-300/30',
    iconColor: 'text-violet-200',
    iconBg: 'bg-violet-400/18 border-violet-300/40',
    accentBar: 'from-violet-300/80 via-fuchsia-300/80 to-purple-400/80',
  },
  {
    modal: 'growth',
    title: '星灵科技',
    shortTitle: '星灵',
    description: '星座护符 · 灵兽研习',
    unlockLevel: 4,
    icon: BookMarked,
    tone: 'from-emerald-500/22 via-teal-950/30 to-ink-950/90 border-jade-300/30',
    iconColor: 'text-jade-300',
    iconBg: 'bg-jade-400/18 border-jade-300/40',
    accentBar: 'from-jade-300/85 via-emerald-300/85 to-teal-400/80',
  },
  {
    modal: 'artifact-gem',
    title: '神器符石',
    shortTitle: '神器',
    description: '神器铸造 · 宝石符文',
    unlockLevel: 1,
    icon: Crown,
    tone: 'from-amber-400/22 via-yellow-950/30 to-ink-950/90 border-gold-300/35',
    iconColor: 'text-amber-200',
    iconBg: 'bg-yellow-400/18 border-amber-300/40',
    accentBar: 'from-yellow-200/85 via-amber-300/90 to-orange-300/80',
  },
  {
    modal: 'p7-pve-towers',
    title: '通天降魔',
    shortTitle: '降魔',
    description: '通天塔 · 封魔 · 试炼',
    unlockLevel: 1,
    icon: Flame,
    tone: 'from-orange-500/22 via-rose-950/30 to-ink-950/90 border-orange-300/35',
    iconColor: 'text-orange-200',
    iconBg: 'bg-orange-400/18 border-orange-300/40',
    accentBar: 'from-orange-300/85 via-amber-300/85 to-rose-400/85',
  },
  {
    modal: 'adventure',
    title: '历练奇遇',
    shortTitle: '奇遇',
    description: '押镖 · 迷宫 · 答题 · 洞天',
    unlockLevel: 5,
    icon: Compass,
    tone: 'from-teal-500/22 via-emerald-950/30 to-ink-950/90 border-teal-300/30',
    iconColor: 'text-teal-200',
    iconBg: 'bg-teal-400/18 border-teal-300/40',
    accentBar: 'from-teal-300/80 via-emerald-300/85 to-jade-300/85',
  },
  {
    modal: 'arena',
    title: '神将榜',
    shortTitle: '神将榜',
    description: '演武排名 · 争锋夺魁',
    unlockLevel: 13,
    icon: Swords,
    tone: 'from-rose-500/22 via-red-950/30 to-ink-950/90 border-rose-300/30',
    iconColor: 'text-rose-200',
    iconBg: 'bg-rose-400/18 border-rose-300/40',
    accentBar: 'from-rose-300/85 via-red-300/85 to-rose-400/80',
  },
  {
    modal: 'pvp',
    title: '实时对决',
    shortTitle: '对决',
    description: '在线匹配 · 巅峰斗阵',
    unlockLevel: 18,
    icon: Wifi,
    tone: 'from-cyan-500/22 via-sky-950/30 to-ink-950/90 border-cyan-300/30',
    iconColor: 'text-cyan-200',
    iconBg: 'bg-cyan-400/18 border-cyan-300/40',
    accentBar: 'from-cyan-300/85 via-sky-300/85 to-teal-300/85',
  },
  {
    modal: 'social',
    title: '仙缘礼册',
    shortTitle: '礼册',
    description: '签到福利 · 成就领取',
    unlockLevel: 12,
    icon: UsersRound,
    tone: 'from-lime-500/22 via-emerald-950/30 to-ink-950/90 border-emerald-300/30',
    iconColor: 'text-emerald-200',
    iconBg: 'bg-emerald-400/18 border-emerald-300/40',
    accentBar: 'from-lime-300/80 via-emerald-300/85 to-jade-300/85',
  },
  {
    modal: 'gm',
    title: '天机阁',
    shortTitle: '天机',
    description: '存档管理 · 调试工具',
    unlockLevel: 1,
    icon: Wrench,
    tone: 'from-slate-400/20 via-slate-900/40 to-ink-950/90 border-slate-300/25',
    iconColor: 'text-slate-200',
    iconBg: 'bg-slate-400/18 border-slate-300/35',
    accentBar: 'from-slate-200/75 via-slate-300/80 to-slate-400/75',
  },
];

export type GameplayDrawerGroupKey = 'experience' | 'competition' | 'social';

export interface GameplayDrawerGroup {
  key: GameplayDrawerGroupKey;
  label: string;
  description: string;
  entries: readonly MoreMenuEntry[];
}

const DRAWER_ENTRY_BY_MODAL = new Map(MORE_MENU.map((entry) => [entry.modal, entry]));

function pickDrawerEntries(modals: readonly GameplayModalType[]): readonly MoreMenuEntry[] {
  return modals.flatMap((modal) => {
    const entry = DRAWER_ENTRY_BY_MODAL.get(modal);
    return entry ? [entry] : [];
  });
}

/** 右侧玩法抽屉只收纳未在主城 HUD 直接露出的玩法，避免与快捷入口重复。 */
export const GAMEPLAY_DRAWER_GROUPS: readonly GameplayDrawerGroup[] = [
  {
    key: 'experience',
    label: '历练',
    description: '降魔 · 星灵 · 神器',
    entries: pickDrawerEntries(['p7-pve-towers', 'adventure', 'growth', 'artifact-gem']),
  },
  {
    key: 'competition',
    label: '竞技',
    description: '演武排名 · 实时对决',
    entries: pickDrawerEntries(['arena', 'pvp']),
  },
  {
    key: 'social',
    label: '社交',
    description: '礼册福利 · 天机阁',
    entries: pickDrawerEntries(['social', 'gm']),
  },
];
