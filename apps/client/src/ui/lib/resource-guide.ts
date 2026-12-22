import { DEFAULT_MAX_STAMINA, RESOURCE_LABELS, STAMINA_RECOVERY_INTERVAL_MS } from '@js/shared';
import type { ResourceKey } from '@js/shared';

export interface ResourceGuideEntry {
  key: ResourceKey;
  name: string;
  shortDesc: string;
  sources: readonly string[];
  uses: readonly string[];
  capRule?: string;
}

const STAMINA_INTERVAL_MINUTES = Math.round(STAMINA_RECOVERY_INTERVAL_MS / 60_000);

export const RESOURCE_GUIDE: Record<ResourceKey, ResourceGuideEntry> = {
  copper: {
    key: 'copper',
    name: RESOURCE_LABELS.copper,
    shortDesc: '浮空仙城通用基础货币，用于城建、武将培养与装备养成。',
    sources: [
      '征战关卡首通、通关与扫荡结算',
      '每日签到（第 1–7 天均含铜钱）',
      '城中奇遇事件与竞技场战斗结算',
      '竞技场每日排名结算、迷宫与部分 P7 玩法奖励',
    ],
    uses: ['主城建筑升级', '武将升级与突破', '装备强化与洗练（以界面消耗提示为准）'],
  },
  gold: {
    key: 'gold',
    name: RESOURCE_LABELS.gold,
    shortDesc: '珍稀仙城金元宝，用于聚贤招募、高阶培养与紧缺补给。',
    sources: [
      '部分征战关卡首通奖励',
      '每日签到（第 1 / 3 / 5 / 7 天）',
      '竞技场每日排名结算（高名次）',
      '迷宫通关 / 祝福与成就奖励',
    ],
    uses: ['聚贤馆元宝求贤招募', '部分高阶养成与补给（以界面消耗提示为准）'],
  },
  spirit: {
    key: 'spirit',
    name: RESOURCE_LABELS.spirit,
    shortDesc: '凝聚天地灵脉的修为灵气，用于感悟星灵与研习仙城科技。',
    sources: [
      '部分征战关卡首通与每日签到（第 2 / 4 / 6 天）',
      '竞技场战斗胜利与每日排名结算',
      '城中奇遇事件、迷宫与 P7 试炼玩法结算',
    ],
    uses: ['武将进阶与突破', '星灵 / 科技等养成消耗（以界面消耗提示为准）'],
  },
  stamina: {
    key: 'stamina',
    name: RESOURCE_LABELS.stamina,
    shortDesc: '大军出征与关卡扫荡消耗的粮草，当前仅随自然恢复补充。',
    sources: [
      `随时间自然恢复（每 ${STAMINA_INTERVAL_MINUTES} 分钟恢复 1 点）`,
    ],
    uses: ['征战关卡出征与扫荡', '需要消耗粮草的 P7 玩法'],
    capRule: `每 ${STAMINA_INTERVAL_MINUTES} 分钟自动恢复 1 点，初始上限 ${DEFAULT_MAX_STAMINA} 点，达到上限后停止自然累积。`,
  },
  friendship: {
    key: 'friendship',
    name: RESOURCE_LABELS.friendship,
    shortDesc: '社交情谊点数；当前版本尚未开放产出与消耗。',
    sources: [
      '当前版本暂无常规获取途径（不会通过签到、互动或助战凭空产出）',
    ],
    uses: ['后续社交玩法（当前版本未开放）'],
  },
};
