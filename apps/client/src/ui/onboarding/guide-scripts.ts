import type { GameplayFeatureKey } from '@js/shared';
import type { GameplayIconTone } from '../hud/GameplayIcon';

export interface GuideStep {
  readonly id: string;
  /** 语义锚点：对应 DOM 的 data-guide-target 属性值 */
  readonly target: string;
  readonly text: string;
  readonly placement?: 'top' | 'bottom' | 'left' | 'right';
  /** 是否需要先展开右侧【仙城玩法】抽屉 */
  readonly requireMenuOpen?: boolean;
  /** 强指引（仅允许点高亮区或跳过）还是弱指引（点遮罩任意处可直接退出）；默认 soft */
  readonly mode?: 'soft' | 'strict';
  /** 条件性目标暂未挂载时（如无可收产出），超时仅本会话延后而不永久标记跳过 */
  readonly deferOnMissing?: boolean;
}

export interface GuideScript {
  readonly id: string;
  readonly title: string;
  readonly triggerLevel: number;
  readonly feature?: GameplayFeatureKey;
  readonly steps: readonly GuideStep[];
}

export interface FeatureUnlockMeta {
  readonly feature: GameplayFeatureKey;
  readonly title: string;
  readonly subtitle: string;
  readonly benefit: string;
  readonly iconAsset: string;
  readonly tone: GameplayIconTone;
  /** 飞入落点对应的 data-guide-target */
  readonly flyTarget: string;
  /** 点击【立即前往体验】时优先衔接的指引脚本 ID */
  readonly guideId?: string;
}

/**
 * Phase 9.6 WP4：渐进解锁玩法的庆典展示元数据（标题、核心收益、图标、飞入目标）。
 */
export const FEATURE_UNLOCK_META: Readonly<Partial<Record<GameplayFeatureKey, FeatureUnlockMeta>>> =
  Object.freeze({
    roster: {
      feature: 'roster',
      title: '武将图鉴 · 兵营',
      subtitle: '兵营落成，名将录开启',
      benefit: '收集并激活武将图鉴与将星录，为全队提供永久属性加成。',
      iconAsset: '/assets/ui/gameplay/roster.webp',
      tone: 'gold',
      flyTarget: 'hud-quick-action-formation',
      guideId: 'guide_formation_slot',
    },
    growth: {
      feature: 'growth',
      title: '星灵科技',
      subtitle: '灵泉引星，战力跃升',
      benefit: '消耗灵气点亮星灵节点与仙城科技，全面强化全军攻防与资源产出。',
      iconAsset: '/assets/ui/gameplay/growth.webp',
      tone: 'teal',
      flyTarget: 'gameplay-menu-toggle',
      guideId: 'guide_growth_star',
    },
    equipment: {
      feature: 'equipment',
      title: '神兵锻造',
      subtitle: '铁匠铺落成，神兵现世',
      benefit: '为上阵武将穿戴并强化神兵套装，激活高阶套装羁绊属性。',
      iconAsset: '/assets/ui/gameplay/equipment.webp',
      tone: 'gold',
      flyTarget: 'hud-quick-action-equipment',
      guideId: 'guide_equipment_enhance',
    },
    recruit: {
      feature: 'recruit',
      title: '聚贤招募',
      subtitle: '聚贤馆落成，广纳英才',
      benefit: '消耗招募令或元宝招募名将，快速组建高星核心阵容。',
      iconAsset: '/assets/ui/gameplay/recruit.webp',
      tone: 'gold',
      flyTarget: 'hud-quick-action-recruit',
      guideId: 'guide_recruit_first',
    },
    social: {
      feature: 'social',
      title: '福利签到',
      subtitle: '七日好礼与成长成就',
      benefit: '每日签到领海量铜钱元宝，达成里程碑解锁稀有奖励。',
      iconAsset: '/assets/ui/gameplay/social.webp',
      tone: 'gold',
      flyTarget: 'gameplay-menu-toggle',
      guideId: 'guide_social_signin',
    },
    arena: {
      feature: 'arena',
      title: '演武场',
      subtitle: '群雄逐鹿，以武会友',
      benefit: '挑战全服主公提升演武排名，每日领取声望与元宝结算。',
      iconAsset: '/assets/ui/gameplay/arena.webp',
      tone: 'crimson',
      flyTarget: 'gameplay-menu-toggle',
      guideId: 'guide_arena_first',
    },
    pvp: {
      feature: 'pvp',
      title: '实时对决',
      subtitle: '跨服竞技场开启',
      benefit: '参与实时匹配对决，冲击赛季段位赢取限定荣誉奖励。',
      iconAsset: '/assets/ui/gameplay/pvp.webp',
      tone: 'crimson',
      flyTarget: 'gameplay-menu-toggle',
    },
    'artifact-gem': {
      feature: 'artifact-gem',
      title: '神器符石',
      subtitle: '上古神器，符石镶嵌',
      benefit: '祭炼专属神器并镶嵌高阶符石，大幅拔高核心输出与生存。',
      iconAsset: '/assets/ui/gameplay/artifact-gem.webp',
      tone: 'gold',
      flyTarget: 'gameplay-menu-toggle',
    },
    adventure: {
      feature: 'adventure',
      title: '历练奇遇',
      subtitle: '秘境游历，奇珍异宝',
      benefit: '探索仙城秘境触发随机奇遇，收获稀有养成材料与灵石。',
      iconAsset: '/assets/ui/gameplay/adventure.webp',
      tone: 'teal',
      flyTarget: 'gameplay-menu-toggle',
    },
    'p7-pve-towers': {
      feature: 'p7-pve-towers',
      title: '通天降魔',
      subtitle: '高阶试炼塔开启',
      benefit: '逐层挑战降魔试炼，首通与每日扫荡产出海量神器强化素材。',
      iconAsset: '/assets/ui/gameplay/p7-pve-towers.webp',
      tone: 'crimson',
      flyTarget: 'gameplay-menu-toggle',
      guideId: 'guide_pve_tower',
    },
    convoy: {
      feature: 'convoy',
      title: '军资护送',
      subtitle: '押镖护粮，收益翻倍',
      benefit: '派遣武将护送军资车队，顺利抵达可获海量铜钱与灵气。',
      iconAsset: '/assets/ui/gameplay/adventure.webp',
      tone: 'gold',
      flyTarget: 'gameplay-menu-toggle',
      guideId: 'guide_convoy_first',
    },
    'world-map': {
      feature: 'world-map',
      title: '大地图争霸',
      subtitle: '九州城池，沙盘演兵',
      benefit: '率军攻占九州名城与资源点，角逐全服霸主荣耀。',
      iconAsset: '/assets/ui/gameplay/campaign.webp',
      tone: 'teal',
      flyTarget: 'gameplay-menu-toggle',
    },
    'god-list': {
      feature: 'god-list',
      title: '封神榜',
      subtitle: '神格觉醒，登临仙班',
      benefit: '开启封神神格修炼，获得终极属性飞跃与全服榜单留名。',
      iconAsset: '/assets/ui/gameplay/arena.webp',
      tone: 'crimson',
      flyTarget: 'gameplay-menu-toggle',
    },
  });

/**
 * Phase 9.6 §3.3.C：10 条核心分阶段语义锚点操作指引脚本。
 */
export const GUIDE_SCRIPTS: Readonly<Record<string, GuideScript>> = Object.freeze({
  guide_first_battle: {
    id: 'guide_first_battle',
    title: '初征天下',
    triggerLevel: 1,
    feature: 'campaign',
    steps: [
      {
        id: 'step_campaign',
        target: 'hud-primary-campaign',
        text: '点击【征战】出征主线首战，推进章节解锁更多仙城玩法！',
        placement: 'top',
        mode: 'strict',
      },
    ],
  },
  guide_formation_slot: {
    id: 'guide_formation_slot',
    title: '排兵布阵',
    triggerLevel: 3,
    feature: 'formation',
    steps: [
      {
        id: 'step_formation',
        target: 'hud-quick-action-formation',
        text: '已解锁新布阵格位，点击【布阵】上阵武将并调整站位。',
        placement: 'top',
        mode: 'strict',
      },
    ],
  },
  guide_growth_star: {
    id: 'guide_growth_star',
    title: '星灵点亮',
    triggerLevel: 4,
    feature: 'growth',
    steps: [
      {
        id: 'step_open_menu',
        target: 'gameplay-menu-toggle',
        text: '【星灵科技】已开启！点击右侧【玩法】展开仙城功能抽屉。',
        placement: 'left',
        mode: 'strict',
      },
      {
        id: 'step_enter_growth',
        target: 'more-entry-growth',
        text: '点击【星灵科技】点亮星灵节点，全面提升队伍战力。',
        placement: 'left',
        requireMenuOpen: true,
      },
    ],
  },
  guide_capital_collect: {
    id: 'guide_capital_collect',
    title: '仙城收菜',
    triggerLevel: 6,
    steps: [
      {
        id: 'step_collect_all',
        target: 'hud-collect-all',
        text: '钱庄已落成，点击【一键收菜】即可快速收取挂机产出的铜钱与灵气。',
        placement: 'top',
        mode: 'soft',
        deferOnMissing: true,
      },
    ],
  },
  guide_equipment_enhance: {
    id: 'guide_equipment_enhance',
    title: '神兵锻造',
    triggerLevel: 8,
    feature: 'equipment',
    steps: [
      {
        id: 'step_equipment',
        target: 'hud-quick-action-equipment',
        text: '铁匠铺落成！点击【神兵】为武将穿戴并强化装备。',
        placement: 'top',
      },
    ],
  },
  guide_recruit_first: {
    id: 'guide_recruit_first',
    title: '聚贤纳才',
    triggerLevel: 10,
    feature: 'recruit',
    steps: [
      {
        id: 'step_recruit',
        target: 'hud-quick-action-recruit',
        text: '聚贤馆开启！点击【聚贤】招募强力名将壮大阵容。',
        placement: 'top',
      },
    ],
  },
  guide_social_signin: {
    id: 'guide_social_signin',
    title: '福利签到',
    triggerLevel: 12,
    feature: 'social',
    steps: [
      {
        id: 'step_open_menu_social',
        target: 'gameplay-menu-toggle',
        text: '【福利签到】已解锁，点击【玩法】查看新增福利入口。',
        placement: 'left',
      },
      {
        id: 'step_enter_social',
        target: 'more-entry-social',
        text: '点击【福利签到】领取七日登录好礼与成长成就奖励。',
        placement: 'left',
        requireMenuOpen: true,
      },
    ],
  },
  guide_arena_first: {
    id: 'guide_arena_first',
    title: '演武首战',
    triggerLevel: 13,
    feature: 'arena',
    steps: [
      {
        id: 'step_open_menu_arena',
        target: 'gameplay-menu-toggle',
        text: '【演武场】已开放，点击【玩法】进入竞技板块。',
        placement: 'left',
      },
      {
        id: 'step_enter_arena',
        target: 'more-entry-arena',
        text: '点击【演武场】发起首场排名挑战，赢取每日元宝结算。',
        placement: 'left',
        requireMenuOpen: true,
      },
    ],
  },
  guide_pve_tower: {
    id: 'guide_pve_tower',
    title: '通天降魔',
    triggerLevel: 23,
    feature: 'p7-pve-towers',
    steps: [
      {
        id: 'step_open_menu_tower',
        target: 'gameplay-menu-toggle',
        text: '【通天降魔】试炼塔已开启，点击【玩法】查看高阶历练。',
        placement: 'left',
      },
      {
        id: 'step_enter_tower',
        target: 'more-entry-p7-pve-towers',
        text: '点击【通天降魔】挑战首层试炼，获取稀有神器材料。',
        placement: 'left',
        requireMenuOpen: true,
      },
    ],
  },
  guide_convoy_first: {
    id: 'guide_convoy_first',
    title: '军资护送',
    triggerLevel: 44,
    feature: 'convoy',
    steps: [
      {
        id: 'step_open_menu_convoy',
        target: 'gameplay-menu-toggle',
        text: '【军资护送】已开启，点击【玩法】展开终局玩法抽屉。',
        placement: 'left',
      },
      {
        id: 'step_enter_convoy',
        target: 'more-entry-convoy',
        text: '点击【军资护送】派遣护送车队，赢取丰厚军资奖励。',
        placement: 'left',
        requireMenuOpen: true,
      },
    ],
  },
});

export function getFeatureUnlockMeta(feature: string): FeatureUnlockMeta | null {
  return FEATURE_UNLOCK_META[feature as GameplayFeatureKey] ?? null;
}

export function getGuideScript(guideId: string | null | undefined): GuideScript | null {
  if (!guideId) return null;
  return GUIDE_SCRIPTS[guideId] ?? null;
}
