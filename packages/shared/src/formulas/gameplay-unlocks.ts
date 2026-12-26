import type { BuildingType } from '../types/enums.js';

/**
 * Phase 9 WP5a / Phase 9.6 WP1: 全系统玩法渐进解锁单一数据源（前后端共用）。
 *
 * 严格与原版 `new_system_tips` 解锁节奏对齐，客户端抽屉动态显隐/预告、按钮禁用
 * 与服务端 HTTP 403 硬锁均必须引用本表，禁止各写一套。
 */
export const GAMEPLAY_FEATURE_KEYS = [
  'campaign',
  'heroes',
  'formation',
  'roster',
  'growth',
  'adventure',
  'equipment',
  'recruit',
  'social',
  'arena',
  'pvp',
  'artifact-gem',
  'p7-pve-towers',
  'god-list',
  'world-map',
  'convoy',
  'quests',
  'mail',
  'shop',
  'treasure-codex',
  'puzzle',
  'city-events',
  'city-patrol',
  'guild',
  'nation',
  'ladder',
  'brawl',
  'teamfight',
  'assault',
  'rescue',
  'craft',
  'pointrace',
  'wp8-progression',
  'wp9-hero-depth',
  'wp10-equipment-tech',
  'wp11-pve-dungeons',
] as const;

export type GameplayFeatureKey = (typeof GAMEPLAY_FEATURE_KEYS)[number];

export type GameplayPhase = 'early' | 'mid' | 'late' | 'endgame';

export type GameplayDrawerStatus = 'hidden' | 'preview' | 'unlocked';

export interface GameplayUnlockRule {
  readonly feature: GameplayFeatureKey;
  /** 解锁所需主公等级 */
  readonly minLevel: number;
  /** 可选：前置主线关卡节点（如 stage_1_3） */
  readonly minStageId?: string;
  /** 预告可见等级：低于此等级时在玩法抽屉中彻底隐藏，避免剧透与拥挤 */
  readonly previewFromLevel: number;
  /** 所属成长阶段 */
  readonly phase: GameplayPhase;
  /** 是否在首次达到条件时触发解锁庆典与操作指引 */
  readonly hasOnboardingGuide: boolean;
}

export const GAMEPLAY_UNLOCK_RULES: Readonly<Record<GameplayFeatureKey, GameplayUnlockRule>> =
  Object.freeze({
    campaign: {
      feature: 'campaign',
      minLevel: 1,
      previewFromLevel: 1,
      phase: 'early',
      hasOnboardingGuide: false,
    },
    heroes: {
      feature: 'heroes',
      minLevel: 1,
      previewFromLevel: 1,
      phase: 'early',
      hasOnboardingGuide: false,
    },
    formation: {
      feature: 'formation',
      minLevel: 1,
      previewFromLevel: 1,
      phase: 'early',
      hasOnboardingGuide: true,
    },
    quests: {
      feature: 'quests',
      minLevel: 1,
      previewFromLevel: 1,
      phase: 'early',
      hasOnboardingGuide: false,
    },
    mail: {
      feature: 'mail',
      minLevel: 1,
      previewFromLevel: 1,
      phase: 'early',
      hasOnboardingGuide: false,
    },
    shop: {
      feature: 'shop',
      minLevel: 1,
      previewFromLevel: 1,
      phase: 'early',
      hasOnboardingGuide: false,
    },
    'treasure-codex': {
      feature: 'treasure-codex',
      minLevel: 1,
      previewFromLevel: 1,
      phase: 'early',
      hasOnboardingGuide: false,
    },
    'city-events': {
      feature: 'city-events',
      minLevel: 1,
      previewFromLevel: 1,
      phase: 'early',
      hasOnboardingGuide: false,
    },
    roster: {
      feature: 'roster',
      minLevel: 3,
      previewFromLevel: 1,
      phase: 'early',
      hasOnboardingGuide: true,
    },
    growth: {
      feature: 'growth',
      minLevel: 4,
      minStageId: 'stage_1_3',
      previewFromLevel: 1,
      phase: 'early',
      hasOnboardingGuide: true,
    },
    'city-patrol': {
      feature: 'city-patrol',
      minLevel: 5,
      previewFromLevel: 3,
      phase: 'early',
      hasOnboardingGuide: false,
    },
    puzzle: {
      feature: 'puzzle',
      minLevel: 6,
      minStageId: 'stage_1_5',
      previewFromLevel: 4,
      phase: 'early',
      hasOnboardingGuide: false,
    },
    equipment: {
      feature: 'equipment',
      minLevel: 8,
      minStageId: 'stage_2_2',
      previewFromLevel: 1,
      phase: 'early',
      hasOnboardingGuide: true,
    },
    recruit: {
      feature: 'recruit',
      minLevel: 10,
      minStageId: 'stage_2_4',
      previewFromLevel: 1,
      phase: 'early',
      hasOnboardingGuide: true,
    },
    social: {
      feature: 'social',
      minLevel: 12,
      minStageId: 'stage_3_1',
      previewFromLevel: 9,
      phase: 'mid',
      hasOnboardingGuide: true,
    },
    guild: {
      feature: 'guild',
      minLevel: 12,
      minStageId: 'stage_3_1',
      previewFromLevel: 9,
      phase: 'mid',
      hasOnboardingGuide: true,
    },
    arena: {
      feature: 'arena',
      minLevel: 13,
      minStageId: 'stage_3_3',
      previewFromLevel: 10,
      phase: 'mid',
      hasOnboardingGuide: true,
    },
    'artifact-gem': {
      feature: 'artifact-gem',
      minLevel: 15,
      minStageId: 'stage_3_6',
      previewFromLevel: 12,
      phase: 'mid',
      hasOnboardingGuide: true,
    },
    pvp: {
      feature: 'pvp',
      minLevel: 18,
      minStageId: 'stage_5_3',
      previewFromLevel: 14,
      phase: 'mid',
      hasOnboardingGuide: true,
    },
    adventure: {
      feature: 'adventure',
      minLevel: 18,
      minStageId: 'stage_5_3',
      previewFromLevel: 14,
      phase: 'mid',
      hasOnboardingGuide: true,
    },
    ladder: {
      feature: 'ladder',
      minLevel: 18,
      previewFromLevel: 14,
      phase: 'mid',
      hasOnboardingGuide: false,
    },
    rescue: {
      feature: 'rescue',
      minLevel: 18,
      previewFromLevel: 14,
      phase: 'mid',
      hasOnboardingGuide: false,
    },
    nation: {
      feature: 'nation',
      minLevel: 20,
      previewFromLevel: 16,
      phase: 'mid',
      hasOnboardingGuide: false,
    },
    brawl: {
      feature: 'brawl',
      minLevel: 20,
      previewFromLevel: 16,
      phase: 'mid',
      hasOnboardingGuide: false,
    },
    assault: {
      feature: 'assault',
      minLevel: 20,
      previewFromLevel: 16,
      phase: 'mid',
      hasOnboardingGuide: false,
    },
    pointrace: {
      feature: 'pointrace',
      minLevel: 20,
      previewFromLevel: 16,
      phase: 'mid',
      hasOnboardingGuide: false,
    },
    'p7-pve-towers': {
      feature: 'p7-pve-towers',
      minLevel: 23,
      minStageId: 'stage_6_6',
      previewFromLevel: 18,
      phase: 'mid',
      hasOnboardingGuide: true,
    },
    teamfight: {
      feature: 'teamfight',
      minLevel: 25,
      previewFromLevel: 20,
      phase: 'late',
      hasOnboardingGuide: false,
    },
    craft: {
      feature: 'craft',
      minLevel: 30,
      previewFromLevel: 25,
      phase: 'late',
      hasOnboardingGuide: false,
    },
    convoy: {
      feature: 'convoy',
      minLevel: 44,
      minStageId: 'stage_16_1',
      previewFromLevel: 38,
      phase: 'late',
      hasOnboardingGuide: true,
    },
    'world-map': {
      feature: 'world-map',
      minLevel: 48,
      previewFromLevel: 42,
      phase: 'endgame',
      hasOnboardingGuide: true,
    },
    'god-list': {
      feature: 'god-list',
      minLevel: 55,
      previewFromLevel: 48,
      phase: 'endgame',
      hasOnboardingGuide: true,
    },
    'wp9-hero-depth': {
      feature: 'wp9-hero-depth',
      minLevel: 20,
      previewFromLevel: 16,
      phase: 'mid',
      hasOnboardingGuide: false,
    },
    'wp11-pve-dungeons': {
      feature: 'wp11-pve-dungeons',
      minLevel: 23,
      previewFromLevel: 18,
      phase: 'mid',
      hasOnboardingGuide: false,
    },
    'wp10-equipment-tech': {
      feature: 'wp10-equipment-tech',
      minLevel: 25,
      previewFromLevel: 20,
      phase: 'late',
      hasOnboardingGuide: false,
    },
    'wp8-progression': {
      feature: 'wp8-progression',
      minLevel: 30,
      previewFromLevel: 24,
      phase: 'late',
      hasOnboardingGuide: false,
    },
  });

export const GAMEPLAY_UNLOCKS: Readonly<Record<GameplayFeatureKey, number>> = Object.freeze(
  GAMEPLAY_FEATURE_KEYS.reduce(
    (acc, key) => {
      acc[key] = GAMEPLAY_UNLOCK_RULES[key].minLevel;
      return acc;
    },
    {} as Record<GameplayFeatureKey, number>,
  ),
);

export const GAMEPLAY_FEATURE_LABELS: Readonly<Record<GameplayFeatureKey, string>> = Object.freeze({
  campaign: '征战天下',
  heroes: '武将殿',
  formation: '排兵布阵',
  roster: '将谱图鉴',
  growth: '星灵科技',
  adventure: '历练奇遇',
  equipment: '神兵行囊',
  recruit: '聚贤馆',
  social: '仙缘礼册',
  arena: '神将榜',
  pvp: '实时对决',
  'artifact-gem': '神器符石',
  'p7-pve-towers': '通天降魔',
  'god-list': '封神榜',
  'world-map': '世界十六城',
  convoy: '完整押镖',
  quests: '任务活跃',
  mail: '飞书传信',
  shop: '坊市',
  'treasure-codex': '珍宝图鉴',
  puzzle: '珍宝拼图',
  'city-events': '主城奇遇',
  'city-patrol': '城市巡查',
  guild: '同盟',
  nation: '国战 47 城',
  ladder: '天梯赛',
  brawl: '比武大乱斗',
  teamfight: '跨服团战',
  assault: '要塞征讨',
  rescue: '烽火驰援',
  craft: '跨服争霸赛',
  pointrace: '分组积分赛',
  'wp8-progression': '将星圣阶',
  'wp9-hero-depth': '武将深度养成',
  'wp10-equipment-tech': '神铸科技',
  'wp11-pve-dungeons': '高阶副本群',
});

/**
 * Phase 9.6 WP3/WP4：有独立解锁庆典与 UI 入口 NEW 徽标追踪的核心渐进玩法集合（前后端共用）。
 * 子功能（如 city-patrol、puzzle、guild、ladder 等无独立抽屉入口项）不纳入此集合，
 * 防止服务端 pendingUnlocks / unseenFeatures 累积无法消除的幽灵键。
 */
export const ONBOARDING_TRACKED_FEATURES: readonly GameplayFeatureKey[] = Object.freeze([
  'roster',
  'growth',
  'equipment',
  'recruit',
  'social',
  'arena',
  'artifact-gem',
  'pvp',
  'adventure',
  'p7-pve-towers',
  'convoy',
  'world-map',
  'god-list',
]);

/**
 * Phase 9.6 WP1：神器符石面板子页签等级门槛（法宝 Lv.15 先开，宝石/符文 Lv.40 开放）。
 */
export const ARTIFACT_GEM_TAB_UNLOCKS = Object.freeze({
  artifact: 15,
  gem: 40,
  rune: 40,
} as const);

export type ArtifactGemTabKey = keyof typeof ARTIFACT_GEM_TAB_UNLOCKS;

/**
 * Phase 9.6 WP1：通天降魔面板子页签等级门槛（试炼 Lv.23 先开，封魔 Lv.27，通天塔/高阶副本 Lv.34）。
 */
export const PVE_TOWERS_TAB_UNLOCKS = Object.freeze({
  trials: 23,
  sealDevil: 27,
  tower: 34,
  dungeons: 34,
} as const);

export type PveTowersTabKey = keyof typeof PVE_TOWERS_TAB_UNLOCKS;

export function parseCampaignStageOrder(stageId: string | null | undefined): number | null {
  if (!stageId) return null;
  const match = /^stage_(\d+)_(\d+)$/.exec(stageId.trim());
  if (!match) return null;
  const chapter = Number(match[1]);
  const index = Number(match[2]);
  if (!Number.isFinite(chapter) || !Number.isFinite(index)) return null;
  return chapter * 100 + index;
}

export function isStageRequirementMet(
  requiredStageId: string | undefined,
  mainStageId: string | null | undefined,
): boolean {
  if (!requiredStageId) return true;
  const reqOrder = parseCampaignStageOrder(requiredStageId);
  if (reqOrder === null) return true;
  const curOrder = parseCampaignStageOrder(mainStageId);
  if (curOrder === null) return false;
  return curOrder >= reqOrder;
}

export interface GameplayUnlockCheckOptions {
  /** 玩家当前最高通关主线关卡 ID（如 'stage_1_3'） */
  readonly mainStageId?: string | null;
  /** 是否启用「等级 + 主线关卡」双轨校验（老账号等级超出阈值 5 级以上自动兼容豁免） */
  readonly enforceStage?: boolean;
}

export function getGameplayUnlockRule(feature: GameplayFeatureKey): GameplayUnlockRule {
  return GAMEPLAY_UNLOCK_RULES[feature];
}

export function getGameplayUnlockLevel(feature: GameplayFeatureKey): number {
  return GAMEPLAY_UNLOCK_RULES[feature].minLevel;
}

export function isGameplayUnlocked(
  feature: GameplayFeatureKey,
  playerLevel: number,
  options?: GameplayUnlockCheckOptions,
): boolean {
  const rule = GAMEPLAY_UNLOCK_RULES[feature];
  if (playerLevel < rule.minLevel) return false;
  if (options?.enforceStage && rule.minStageId) {
    // 兼容存量老账号/高阶存档：若等级已远超解锁门槛（>= minLevel + 5），自动豁免前置关卡限制
    if (playerLevel >= rule.minLevel + 5) return true;
    return isStageRequirementMet(rule.minStageId, options.mainStageId);
  }
  return true;
}

export function isGameplayPreviewVisible(
  feature: GameplayFeatureKey,
  playerLevel: number,
  options?: GameplayUnlockCheckOptions,
): boolean {
  const rule = GAMEPLAY_UNLOCK_RULES[feature];
  return (
    playerLevel >= rule.previewFromLevel && !isGameplayUnlocked(feature, playerLevel, options)
  );
}

export function isGameplayVisibleInDrawer(feature: GameplayFeatureKey, playerLevel: number): boolean {
  return playerLevel >= GAMEPLAY_UNLOCK_RULES[feature].previewFromLevel;
}

export function getGameplayDrawerStatus(
  feature: GameplayFeatureKey,
  playerLevel: number,
  options?: GameplayUnlockCheckOptions,
): GameplayDrawerStatus {
  const rule = GAMEPLAY_UNLOCK_RULES[feature];
  if (isGameplayUnlocked(feature, playerLevel, options)) return 'unlocked';
  if (playerLevel >= rule.previewFromLevel) return 'preview';
  return 'hidden';
}

/**
 * Phase 9.6 WP1: 主城 6 大 3D 建筑等级准入表（前后端共用）。
 * 创角仅开主殿，随主公等级逐步开放兵营、灵泉、钱庄、铁匠铺与聚贤馆。
 */
export const BUILDING_UNLOCK_LEVELS: Readonly<Record<BuildingType, number>> = Object.freeze({
  MAIN_HALL: 1,
  BARRACKS: 3,
  SPIRIT_SPRING: 4,
  BANK: 6,
  FORGE: 8,
  RECRUIT_HALL: 10,
});

export function getBuildingUnlockLevel(buildingType: BuildingType): number {
  return BUILDING_UNLOCK_LEVELS[buildingType];
}

export function isBuildingUnlocked(buildingType: BuildingType, playerLevel: number): boolean {
  return playerLevel >= BUILDING_UNLOCK_LEVELS[buildingType];
}
