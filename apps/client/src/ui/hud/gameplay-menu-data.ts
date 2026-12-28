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
  type LucideIcon,
} from 'lucide-react';
import { GAMEPLAY_UNLOCKS } from '@js/shared';
import type { GameplayIconTone } from './GameplayIcon';

export type GameplayModalType =
  | 'recruit'
  | 'roster'
  | 'equipment'
  | 'growth'
  | 'artifact-gem'
  | 'p7-pve-towers'
  | 'heaven-expedition'
  | 'trial-maze'
  | 'anecdote'
  | 'adventure'
  | 'arena'
  | 'pvp'
  | 'social';

export interface MoreMenuEntry {
  modal: GameplayModalType;
  title: string;
  /** 独立 HUD 悬浮按钮专用 2~3 字极简短名 */
  shortTitle: string;
  description: string;
  unlockLevel: number;
  /** 矢量回退图标；AI 重制图标未通过人工美术验收前不接入客户端资源。 */
  fallbackIcon: LucideIcon;
  /** 保留 icon 别名兼容旧引用 */
  icon: LucideIcon;
  /** P9.5 WP5 复用的原版底座升级图标（/assets/ui/gameplay/*.webp，256/原尺寸 RGBA WebP） */
  iconAsset?: string;
  /** 分组统一光效色系 */
  tone: GameplayIconTone;
}

export const MORE_MENU: readonly MoreMenuEntry[] = [
  {
    modal: 'recruit',
    title: '聚贤馆',
    shortTitle: '聚贤',
    description: '单抽十连 · 广纳名将',
    unlockLevel: GAMEPLAY_UNLOCKS.recruit,
    fallbackIcon: Sparkles,
    icon: Sparkles,
    iconAsset: '/assets/ui/gameplay/recruit.webp',
    tone: 'gold',
  },
  {
    modal: 'roster',
    title: '将谱图鉴',
    shortTitle: '图鉴',
    description: '全量395将 · 升星突破',
    unlockLevel: GAMEPLAY_UNLOCKS.roster,
    fallbackIcon: BookOpen,
    icon: BookOpen,
    iconAsset: '/assets/ui/gameplay/roster.webp',
    tone: 'gold',
  },
  {
    modal: 'equipment',
    title: '神兵行囊',
    shortTitle: '神兵',
    description: '装备强化 · 词条洗练',
    unlockLevel: GAMEPLAY_UNLOCKS.equipment,
    fallbackIcon: Backpack,
    icon: Backpack,
    iconAsset: '/assets/ui/gameplay/equipment.webp',
    tone: 'gold',
  },
  {
    modal: 'growth',
    title: '星灵科技',
    shortTitle: '星灵',
    description: '星座护符 · 灵兽研习',
    unlockLevel: GAMEPLAY_UNLOCKS.growth,
    fallbackIcon: BookMarked,
    icon: BookMarked,
    iconAsset: '/assets/ui/gameplay/growth.webp',
    tone: 'teal',
  },
  {
    modal: 'artifact-gem',
    title: '神器符石',
    shortTitle: '神器',
    description: '神器铸造 · 宝石符文',
    unlockLevel: GAMEPLAY_UNLOCKS['artifact-gem'],
    fallbackIcon: Crown,
    icon: Crown,
    iconAsset: '/assets/ui/gameplay/artifact-gem.webp',
    tone: 'teal',
  },
  {
    modal: 'p7-pve-towers',
    title: '通天降魔',
    shortTitle: '降魔',
    description: '通天塔 · 封魔 · 试炼',
    unlockLevel: GAMEPLAY_UNLOCKS['p7-pve-towers'],
    fallbackIcon: Flame,
    icon: Flame,
    tone: 'teal',
  },
  {
    modal: 'adventure',
    title: '历练奇遇',
    shortTitle: '奇遇',
    description: '押镖 · 迷宫 · 答题 · 洞天',
    unlockLevel: GAMEPLAY_UNLOCKS.adventure,
    fallbackIcon: Compass,
    icon: Compass,
    tone: 'teal',
  },
  {
    modal: 'arena',
    title: '神将榜',
    shortTitle: '神将榜',
    description: '演武排名 · 争锋夺魁',
    unlockLevel: GAMEPLAY_UNLOCKS.arena,
    fallbackIcon: Swords,
    icon: Swords,
    tone: 'crimson',
  },
  {
    modal: 'pvp',
    title: '实时对决',
    shortTitle: '对决',
    description: '在线匹配 · 巅峰斗阵',
    unlockLevel: GAMEPLAY_UNLOCKS.pvp,
    fallbackIcon: Wifi,
    icon: Wifi,
    tone: 'crimson',
  },
  {
    modal: 'social',
    title: '仙缘礼册',
    shortTitle: '礼册',
    description: '签到福利 · 成就领取',
    unlockLevel: GAMEPLAY_UNLOCKS.social,
    fallbackIcon: UsersRound,
    icon: UsersRound,
    iconAsset: '/assets/ui/gameplay/social.webp',
    tone: 'gold',
  },
];

/** Wave 6B 天界征战：独立于原玩法解锁表，Lv.1 即可进入无限幻境·试炼。 */
export const WAVE6B_DRAWER_ENTRIES: readonly MoreMenuEntry[] = [
  {
    modal: 'trial-maze',
    title: '试炼迷宫',
    shortTitle: '迷宫',
    description: '寻游探索 · 遥控骰子',
    unlockLevel: 25,
    fallbackIcon: Compass,
    icon: Compass,
    tone: 'teal',
  },
  {
    modal: 'anecdote',
    title: '外传战役',
    shortTitle: '外传',
    description: '英雄外传 · 精英战役',
    unlockLevel: 30,
    fallbackIcon: BookMarked,
    icon: BookMarked,
    tone: 'crimson',
  },
  {
    modal: 'heaven-expedition',
    title: '天界征战',
    shortTitle: '天界',
    description: '无限幻境 · 天界试炼',
    unlockLevel: 1,
    fallbackIcon: Sparkles,
    icon: Sparkles,
    tone: 'gold',
  },
];

export type GameplayDrawerGroupKey = 'experience' | 'competition' | 'social';

export interface GameplayDrawerGroup {
  key: GameplayDrawerGroupKey;
  label: string;
  description: string;
  tone: GameplayIconTone;
  entries: readonly MoreMenuEntry[];
}

const DRAWER_ENTRY_BY_MODAL = new Map(MORE_MENU.map((entry) => [entry.modal, entry]));

function pickDrawerEntries(modals: readonly GameplayModalType[]): readonly MoreMenuEntry[] {
  return modals.flatMap((modal) => {
    const entry = DRAWER_ENTRY_BY_MODAL.get(modal);
    return entry ? [entry] : [];
  });
}

/**
 * 右侧「仙城玩法」玩家分组（7 个核心玩法入口）。
 * 运营与 GM 能力统一收口至服务端 /admin 控制台，不再在客户端内嵌天机阁调试入口。
 */
export const GAMEPLAY_DRAWER_GROUPS: readonly GameplayDrawerGroup[] = [
  {
    key: 'experience',
    label: '历练',
    description: '降魔 · 奇遇 · 星灵 · 神器',
    tone: 'teal',
    entries: pickDrawerEntries(['p7-pve-towers', 'adventure', 'growth', 'artifact-gem']),
  },
  {
    key: 'competition',
    label: '竞技',
    description: '演武排名 · 实时对决',
    tone: 'crimson',
    entries: pickDrawerEntries(['arena', 'pvp']),
  },
  {
    key: 'social',
    label: '社交',
    description: '签到福利 · 仙缘礼册',
    tone: 'gold',
    entries: pickDrawerEntries(['social']),
  },
];

export type Wp14aDrawerModalType = 'god-list' | 'world-map' | 'convoy';

export interface Wp14aMenuEntry {
  modal: Wp14aDrawerModalType;
  title: string;
  description: string;
  unlockLevel: number;
  fallbackIcon: LucideIcon;
  tone: GameplayIconTone;
}

/** WP14A 封神榜/世界/押镖独立入口；不并入 MORE_MENU，保留旧玩法导航数量契约，并接入统一解锁表。 */
export const WP14A_DRAWER_ENTRIES: readonly Wp14aMenuEntry[] = [
  {
    modal: 'god-list',
    title: '封神榜',
    description: '神格装备 · 升级 · 成就',
    unlockLevel: GAMEPLAY_UNLOCKS['god-list'],
    fallbackIcon: Crown,
    tone: 'gold',
  },
  {
    modal: 'world-map',
    title: '世界十六城',
    description: '巡查 · 占领 · 资源产出',
    unlockLevel: GAMEPLAY_UNLOCKS['world-map'],
    fallbackIcon: Compass,
    tone: 'teal',
  },
  {
    modal: 'convoy',
    title: '完整押镖',
    description: '16段镖路 · 红商 · 劫镖',
    unlockLevel: GAMEPLAY_UNLOCKS.convoy,
    fallbackIcon: Swords,
    tone: 'crimson',
  },
];

export interface GameplayDrawerLayout {
  width: 280 | 420 | 560;
  gridColsClass: string;
}

/**
 * Phase 9.6 WP2: 玩法抽屉宽度与网格列数随已开放玩法数量动态伸缩。
 * 1–3 个 → 280px（2~3列）；4–6 个 → 420px（3列）；7+ 个 → 560px（3~4列）。
 */
export function computeGameplayDrawerLayout(unlockedCount: number): GameplayDrawerLayout {
  if (unlockedCount <= 3) {
    return { width: 280, gridColsClass: 'grid-cols-2 sm:grid-cols-3' };
  }
  if (unlockedCount <= 6) {
    return { width: 420, gridColsClass: 'grid-cols-3' };
  }
  return { width: 560, gridColsClass: 'grid-cols-3 sm:grid-cols-4' };
}
