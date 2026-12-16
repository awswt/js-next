import { Coins, Crown, Hammer, Sparkles, Swords, UserRound } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { BuildingType } from '@js/shared';

export const BUILDING_ICONS: Record<BuildingType, LucideIcon> = {
  MAIN_HALL: Crown,
  BARRACKS: Swords,
  BANK: Coins,
  SPIRIT_SPRING: Sparkles,
  FORGE: Hammer,
  RECRUIT_HALL: UserRound,
};

export const BUILDING_DESCRIPTIONS: Record<BuildingType, string> = {
  MAIN_HALL: '浮空城的中枢殿宇，统筹百业，也决定整座仙城可晋升的格局。',
  BARRACKS: '演武练兵之所，为日后征战天下的将士打磨锋芒。',
  BANK: '汇聚四方铜钱与灵玉，让云城财脉生生不息。',
  SPIRIT_SPRING: '引云海灵脉入泉，涓涓灵气滋养整座仙城。',
  FORGE: '炉火映照云纹，锻造兵甲与灵器的百炼工坊。',
  RECRUIT_HALL: '张榜纳贤、结识英杰，为云城聚拢天下良才。',
};
