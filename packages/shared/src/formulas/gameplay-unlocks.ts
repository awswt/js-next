/**
 * Phase 9 WP5a: 全系统玩法等级解锁单一数据源（前后端共用）。
 *
 * 严格与原版解锁表对齐（含解决聚贤馆 Lv.1/Lv.10 冲突，统一为 Lv.10）。
 * 客户端按钮禁用与服务端 403 硬锁均必须引用本表，禁止各写一套。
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
] as const;

export type GameplayFeatureKey = (typeof GAMEPLAY_FEATURE_KEYS)[number];

export const GAMEPLAY_UNLOCKS: Readonly<Record<GameplayFeatureKey, number>> = Object.freeze({
  campaign: 1,
  heroes: 1,
  formation: 1,
  'artifact-gem': 1,
  'p7-pve-towers': 1,
  quests: 1,
  mail: 1,
  shop: 1,
  'treasure-codex': 1,
  'city-events': 1,
  'city-patrol': 5,
  puzzle: 6,
  roster: 3,
  growth: 4,
  adventure: 5,
  equipment: 8,
  recruit: 10,
  social: 12,
  arena: 13,
  pvp: 18,
  guild: 12,
  nation: 20,
  ladder: 18,
  brawl: 20,
  teamfight: 25,
  assault: 20,
  rescue: 18,
  craft: 30,
  pointrace: 20,
});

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
});

export function getGameplayUnlockLevel(feature: GameplayFeatureKey): number {
  return GAMEPLAY_UNLOCKS[feature];
}

export function isGameplayUnlocked(feature: GameplayFeatureKey, playerLevel: number): boolean {
  return playerLevel >= GAMEPLAY_UNLOCKS[feature];
}
