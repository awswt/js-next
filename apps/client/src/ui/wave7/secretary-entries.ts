import { getGameplayUnlockLevel } from '@js/shared';
import { useUiStore } from '../../stores/ui-store';
import { useWave7HubModalStore } from './wave7-hub-modal-store';

type GameplayFeatureKey = Parameters<typeof getGameplayUnlockLevel>[0];

export type SecretaryCategory = 1 | 2 | 3;

export type SecretaryHighlightKind = 'craft' | 'craft_tactic' | 'daily_ranking';

export type OpenModalFn = ReturnType<typeof useUiStore.getState>['openModal'];

export interface SecretaryEntryDef {
  readonly key: string;
  readonly label: string;
  readonly shortLabel: string;
  readonly category: SecretaryCategory;
  readonly featureKey?: GameplayFeatureKey;
  readonly minLevel?: number;
  readonly highlight?: SecretaryHighlightKind;
  readonly iconText: string;
  readonly action: (openModal: OpenModalFn) => void;
}

export const SECRETARY_CATEGORY_TITLES: Readonly<Record<SecretaryCategory, string>> = {
  1: '资源福利',
  2: '竞技玩法',
  3: '其他功能',
};

/** 原版 SecretaryUI.cs 常量：btnstep=79、paging_time=0.3s、视口 630、图标 59、可视槽 8、行距 123。 */
export const SECRETARY_LAYOUT = {
  btnStepPx: 79,
  pagingTimeSec: 0.3,
  viewportWidthPx: 630,
  iconSizePx: 59,
  visibleSlots: 8,
  rowGapPx: 123,
} as const;

export const SECRETARY_ENTRIES: readonly SecretaryEntryDef[] = [
  // 第 1 行 RESOURCE（资源福利，9 项）
  { key: 'mail', label: '飞书传信', shortLabel: '邮件', category: 1, featureKey: 'mail', iconText: '信', action: (openModal) => openModal({ type: 'mail' }) },
  { key: 'shop', label: '坊市采购', shortLabel: '坊市', category: 1, featureKey: 'shop', iconText: '市', action: (openModal) => openModal({ type: 'shop', initialTab: 'featured' }) },
  { key: 'shop_limited', label: '限时坊市', shortLabel: '特惠', category: 1, featureKey: 'shop', iconText: '惠', action: (openModal) => openModal({ type: 'shop', initialTab: 'limited' }) },
  { key: 'welfare', label: '仙缘福利', shortLabel: '福利', category: 1, featureKey: 'social', iconText: '福', action: (openModal) => openModal({ type: 'social', initialTab: 'welfare' }) },
  { key: 'recruit', label: '聚贤招贤', shortLabel: '招贤', category: 1, featureKey: 'recruit', iconText: '贤', action: (openModal) => openModal({ type: 'recruit' }) },
  { key: 'convoy', label: '完整押镖', shortLabel: '押镖', category: 1, featureKey: 'convoy', iconText: '镖', action: (openModal) => openModal({ type: 'convoy' }) },
  { key: 'adventure', label: '历练奇遇', shortLabel: '历练', category: 1, featureKey: 'adventure', iconText: '历', action: (openModal) => openModal({ type: 'adventure', initialTab: 'maze' }) },
  { key: 'player_mall', label: '福利商城', shortLabel: '商城', category: 1, featureKey: 'shop', iconText: '商', action: (openModal) => openModal({ type: 'player-mall', initialTab: 'goods' }) },
  { key: 'club_welfare', label: '俱乐部福利会', shortLabel: '福利会', category: 1, minLevel: 20, iconText: '团', action: () => useWave7HubModalStore.getState().openModalKind('club') },
  // 第 2 行 PLAY（竞技玩法，9 项）
  { key: 'campaign', label: '征战天下', shortLabel: '征战', category: 2, featureKey: 'campaign', iconText: '征', action: (openModal) => openModal({ type: 'campaign' }) },
  { key: 'arena', label: '神将榜', shortLabel: '神将榜', category: 2, featureKey: 'arena', iconText: '神', action: (openModal) => openModal({ type: 'arena' }) },
  { key: 'pvp', label: '实时对决', shortLabel: '对决', category: 2, featureKey: 'pvp', iconText: '斗', action: (openModal) => openModal({ type: 'pvp' }) },
  { key: 'ladder', label: '天梯赛', shortLabel: '天梯', category: 2, featureKey: 'ladder', iconText: '梯', action: (openModal) => openModal({ type: 'wp13', initialTab: 'ladder' }) },
  { key: 'brawl', label: '大乱斗', shortLabel: '乱斗', category: 2, featureKey: 'brawl', iconText: '乱', action: (openModal) => openModal({ type: 'wp13', initialTab: 'brawl' }) },
  { key: 'cross_craft', label: '跨服争霸', shortLabel: '争霸', category: 2, featureKey: 'craft', highlight: 'craft', iconText: '霸', action: (openModal) => openModal({ type: 'wp13', initialTab: 'cross' }) },
  { key: 'pointrace', label: '分组积分赛', shortLabel: '积分赛', category: 2, featureKey: 'pointrace', highlight: 'daily_ranking', iconText: '榜', action: (openModal) => openModal({ type: 'wp13', initialTab: 'pointrace' }) },
  { key: 'world_map', label: '世界十六城', shortLabel: '十六城', category: 2, featureKey: 'world-map', iconText: '城', action: (openModal) => openModal({ type: 'world-map' }) },
  { key: 'nation', label: '九州国战', shortLabel: '国战', category: 2, featureKey: 'nation', iconText: '国', action: (openModal) => openModal({ type: 'wp13', initialTab: 'nation' }) },
  // 第 3 行 ELSE（其他功能，7 项）
  { key: 'dianjiangtai', label: '点将台', shortLabel: '点将台', category: 3, minLevel: 1, iconText: '将', action: () => useWave7HubModalStore.getState().openModalKind('dianjiangtai') },
  { key: 'equipment', label: '神兵行囊', shortLabel: '装备', category: 3, featureKey: 'equipment', iconText: '装', action: (openModal) => openModal({ type: 'equipment' }) },
  { key: 'wp10_equipment', label: '神铸护符', shortLabel: '护符', category: 3, featureKey: 'wp10-equipment-tech', iconText: '符', action: (openModal) => openModal({ type: 'wp10-equipment' }) },
  { key: 'artifact_gem', label: '神器符石', shortLabel: '符石', category: 3, featureKey: 'artifact-gem', iconText: '宝', action: (openModal) => openModal({ type: 'artifact-gem' }) },
  { key: 'roster', label: '将谱图鉴', shortLabel: '图鉴', category: 3, featureKey: 'roster', iconText: '谱', action: (openModal) => openModal({ type: 'roster' }) },
  { key: 'wp9_hub', label: '府邸养成', shortLabel: '府邸', category: 3, featureKey: 'wp9-hero-depth', iconText: '府', action: (openModal) => openModal({ type: 'wp9-hub' }) },
  { key: 'god_list', label: '封神榜', shortLabel: '封神', category: 3, featureKey: 'god-list', iconText: '封', action: (openModal) => openModal({ type: 'god-list', initialTab: 'god' }) },
];

/** 对应原版 SecretaryUI.cs getBtnCount() 的 checker 过滤与三行分类：只返回已解锁条目。 */
export function filterSecretaryEntriesByLevel(
  playerLevel: number,
): Record<SecretaryCategory, SecretaryEntryDef[]> {
  const level = Number.isFinite(playerLevel) ? Math.max(1, Math.floor(playerLevel)) : 1;
  const rows: Record<SecretaryCategory, SecretaryEntryDef[]> = { 1: [], 2: [], 3: [] };
  for (const item of SECRETARY_ENTRIES) {
    const unlockLevel = item.featureKey ? getGameplayUnlockLevel(item.featureKey) : (item.minLevel ?? 1);
    if (level >= unlockLevel) rows[item.category].push(item);
  }
  return rows;
}

/** 原版 drawPageTurning 翻页纯函数：左翻 btnIdx > 0 时 -1，右翻 btnIdx < count - 8 时 +1，步长严格为 1 槽。 */
export function stepSecretaryPage(currentBtnIdx: number, count: number, direction: -1 | 1): number {
  if (direction === -1) {
    return currentBtnIdx > 0 ? currentBtnIdx - 1 : currentBtnIdx;
  }
  return currentBtnIdx < count - SECRETARY_LAYOUT.visibleSlots ? currentBtnIdx + 1 : currentBtnIdx;
}

export function canStepSecretaryPage(currentBtnIdx: number, count: number, direction: -1 | 1): boolean {
  return stepSecretaryPage(currentBtnIdx, count, direction) !== currentBtnIdx;
}

export function secretaryTrackOffsetPx(btnIdx: number): number {
  const shifted = -(Math.max(0, Math.floor(btnIdx)) * SECRETARY_LAYOUT.btnStepPx);
  return shifted === 0 ? 0 : shifted;
}

/**
 * 条目点击编排：必须先关闭小秘书（清空 Wave7Hub store），再执行 action。
 * 这样跳自有浮层（club/dianjiangtai）时 openModalKind 不会被随后执行的 onClose 覆盖。
 */
export function runSecretaryEntry(
  item: SecretaryEntryDef,
  onClose: () => void,
  openModal: OpenModalFn,
): void {
  onClose();
  item.action(openModal);
}
