import type { Reward } from '@js/shared';
import { REWARD_TYPE_LABELS } from './format';
import { getArtifactIconUrl, getItemIconUrl } from './p7-assets';
import { resolvePublicAssetUrl } from '../net/endpoints';
import type { ItemQuality } from '../ui/kit/ItemSlot';
import type { RewardDisplayItem } from '../ui/kit/RewardIconRow';

export interface TreasureKindMeta {
  /** 原版中文显示名（来自 data/tables/seed/wp12-content.json treasureKinds）。 */
  label: string;
  /** 位于 apps/client/public/assets/p7/items/<iconStem>.webp 的升级图标文件名（无扩展名）。 */
  iconStem?: string;
}

/**
 * 原版 99 项 treasure_types（wp12-content.json）完整中文名与已验证升级图标映射。
 * 每一项 iconStem 均已与 apps/client/public/assets/p7/items/*.webp 核对一致，零 404。
 */
export const TREASURE_KIND_META: Readonly<Record<string, TreasureKindMeta>> = {
  skill: { label: '技能' },
  speciality: { label: '特技' },
  equipment: { label: '装备' },
  money: { label: '钱币', iconStem: 'money' },
  mana: { label: '灵气', iconStem: 'mana' },
  practice: { label: '战魂', iconStem: 'practice' },
  gold: { label: '元宝', iconStem: 'gold' },
  experience: { label: '经验值', iconStem: 'experience' },
  spirit_food: { label: '灵兽仙果', iconStem: 'spirit_food' },
  enchant_stone: { label: '强化石', iconStem: 'enchant_stone' },
  stamina: { label: '体力', iconStem: 'stamina' },
  energy: { label: '活力', iconStem: 'energy' },
  relic: { label: '文物古籍', iconStem: 'relic' },
  gem: { label: '宝石', iconStem: 'gem' },
  jade: { label: '火玉', iconStem: 'jade' },
  iron: { label: '精铁', iconStem: 'iron' },
  glass: { label: '琉璃', iconStem: 'glass' },
  reputation: { label: '声望', iconStem: 'nation_reputation' },
  nation_reputation: { label: '军衔值', iconStem: 'nation_reputation' },
  armytype: { label: '兵种' },
  nation_contribution: { label: '战功', iconStem: 'nation_contribution' },
  reforge: { label: '灵石', iconStem: 'reforge' },
  guild_contribution: { label: '同盟贡献', iconStem: 'guild_contribution' },
  weapon_material: { label: '武器矿石', iconStem: 'weapon_material2' },
  weapon_soul: { label: '武器木', iconStem: 'weapon_soul2' },
  weapon_gem: { label: '武器宝石', iconStem: 'weapon_gem2' },
  armor_material: { label: '盔甲矿石', iconStem: 'armor_material2' },
  armor_soul: { label: '盔甲木', iconStem: 'armor_soul2' },
  armor_gem: { label: '盔甲宝石', iconStem: 'armor_gem2' },
  stone: { label: '铭石', iconStem: 'stone' },
  food_demand: { label: '食物民需', iconStem: 'food_demand' },
  goods_demand: { label: '日用品民需', iconStem: 'goods_demand' },
  magic_demand: { label: '魔法物品民需', iconStem: 'magic_demand' },
  stone_demand: { label: '铭石民需', iconStem: 'stone_demand' },
  guild_exp: { label: '同盟经验', iconStem: 'guild_exp' },
  artifact: { label: '法宝', iconStem: 'relic' },
  enchant_pick: { label: '银采石镐', iconStem: 'enchant_pick' },
  generalsoul_blue: { label: '蓝魂', iconStem: 'generalsoul_blue' },
  generalsoul_purple: { label: '紫魂', iconStem: 'generalsoul_purple' },
  generalsoul_orange: { label: '橙魂', iconStem: 'generalsoul_orange' },
  generalsoul_red: { label: '红魂', iconStem: 'generalsoul_red' },
  amulet: { label: '护符', iconStem: 'amulet' },
  formslot: { label: '出阵人数', iconStem: 'formslot' },
  gem_shard: { label: '宝石碎片', iconStem: 'gem_shard' },
  gem_essence: { label: '宝石精华', iconStem: 'gem_essence' },
  skill_point: { label: '技能点', iconStem: 'skill_point' },
  fruit1: { label: '虬龙珠', iconStem: 'fruit1' },
  fruit2: { label: '蛟龙珠', iconStem: 'fruit2' },
  fruit3: { label: '青龙珠', iconStem: 'fruit3' },
  fruit4: { label: '黑龙珠', iconStem: 'fruit4' },
  fruit5: { label: '黄龙珠', iconStem: 'fruit5' },
  spirit_skill: { label: '灵兽技能', iconStem: 'spirit_skill_money' },
  special_gem: { label: '特殊宝石', iconStem: 'gem' },
  spirit_skill_money: { label: '灵兽技能碎片', iconStem: 'spirit_skill_money' },
  hero_token: { label: '英雄帖', iconStem: 'hero_token' },
  dark_iron: { label: '玄铁', iconStem: 'dark_iron' },
  skytower_challenge: { label: '八卦体力', iconStem: 'skytower_challenge' },
  nation_resource: { label: '战略资源', iconStem: 'nation_resource' },
  rune: { label: '符石', iconStem: 'rune1' },
  diamond: { label: '金钻', iconStem: 'diamond' },
  anecdote_hero: { label: '英雄挑战次数', iconStem: 'anecdote_hero' },
  high_stone: { label: '高阶铭石', iconStem: 'high_stone' },
  building_drawing: { label: '建造图纸', iconStem: 'building_material' },
  building_material: { label: '建材', iconStem: 'building_material' },
  friend_point: { label: '友情点', iconStem: 'friend_point' },
  friend_exp: { label: '友情经验', iconStem: 'friend_exp' },
  honor_point: { label: '荣誉点', iconStem: 'nation_contribution' },
  tech_book: { label: '兵书残卷', iconStem: 'tech_book' },
  assault_score: { label: '征讨积分', iconStem: 'assault_score' },
  assault_stamina: { label: '征讨体力', iconStem: 'assault_stamina' },
  coupon: { label: '抵扣券', iconStem: 'coupon' },
  lottery_ticket: { label: '抽奖券', iconStem: 'ladder_gift' },
  dragon_soul: { label: '龙灵', iconStem: 'dragon_soul' },
  spirit_essence_blue: { label: '蓝色精魄', iconStem: 'generalsoul_blue' },
  spirit_essence_purple: { label: '紫色精魄', iconStem: 'generalsoul_purple' },
  spirit_essence_orange: { label: '橙色精魄', iconStem: 'generalsoul_orange' },
  craft_point: { label: '争霸积分', iconStem: 'craft_point' },
  craft_bet_point: { label: '争霸竞猜积分', iconStem: 'craft_bet_point' },
  rescue_token_green: { label: '绿色信物', iconStem: 'hero_token' },
  rescue_token_blue: { label: '蓝色信物', iconStem: 'hero_token' },
  rescue_token_purple: { label: '紫色信物', iconStem: 'hero_token' },
  rescue_token_orange: { label: '橙色信物', iconStem: 'hero_token' },
  special_amulet: { label: '特殊护符', iconStem: 'amulet' },
  random_rune: { label: '随机符石', iconStem: 'rune1' },
  laketemple_stamina: { label: '兑泽寺体力', iconStem: 'laketemple_stamina' },
  laketemple_point: { label: '兑泽积分', iconStem: 'laketemple_point' },
  amulet_forge_tool: { label: '天工宝具', iconStem: 'amulet' },
  spirit_exp: { label: '灵兽经验', iconStem: 'spirit_food' },
  god_list_slot: { label: '封神位', iconStem: 'god_list_slot' },
  god_list_element: { label: '神性精华', iconStem: 'god_list_element' },
  general_public_exp: { label: '将星录经验', iconStem: 'general_public_exp' },
  formation_set: { label: '洛书', iconStem: 'formation_set' },
  divine_soul: { label: '圣魂', iconStem: 'generalsoul_red' },
  general_card: { label: '将领卡牌', iconStem: 'general_card' },
  general_seal: { label: '将印', iconStem: 'hero_token' },
  icon: { label: '头像' },
  card_lottery_ticket: { label: '将令', iconStem: 'hero_token' },
  ladder_gift: { label: '神赐', iconStem: 'ladder_gift' },
  // 常见别称与复合键兜底
  copper: { label: '铜币', iconStem: 'money' },
  spirit: { label: '战魂', iconStem: 'practice' },
  enchant_pick_gold: { label: '金采石镐', iconStem: 'enchant_pick' },
  item_mat_xuantie: { label: '玄铁', iconStem: 'dark_iron' },
  item_mat_enhance_stone: { label: '强化石', iconStem: 'enchant_stone' },
  item_mat_xingchen: { label: '高阶铭石', iconStem: 'high_stone' },
  item_consumable_stamina: { label: '灵兽仙果', iconStem: 'spirit_food' },
  item_consumable_spirit_food: { label: '灵兽仙果', iconStem: 'spirit_food' },
  item_treasure_mibao: { label: '神赐', iconStem: 'ladder_gift' },
  pve_ticket: { label: '征讨令', iconStem: 'pve_ticket' },
  soul_blue: { label: '蓝魂', iconStem: 'generalsoul_blue' },
  soul_purple: { label: '紫魂', iconStem: 'generalsoul_purple' },
  soul_orange: { label: '橙魂', iconStem: 'generalsoul_orange' },
  soul_red: { label: '红魂', iconStem: 'generalsoul_red' },
};

const KNOWN_DIRECT_STEM_SET = new Set([
  'amulet', 'building_material', 'dark_iron', 'diamond', 'enchant_pick',
  'enchant_stone', 'energy', 'formation_set', 'fruit1', 'fruit2', 'fruit3',
  'fruit4', 'fruit5', 'gem', 'gem_essence', 'gem_shard', 'generalsoul_blue',
  'generalsoul_orange', 'generalsoul_purple', 'generalsoul_red', 'glass',
  'guild_contribution', 'guild_exp', 'hero_token', 'high_stone', 'iron', 'jade',
  'ladder_gift', 'nation_contribution', 'nation_reputation', 'nation_resource',
  'reforge', 'relic', 'spirit_food', 'spirit_skill_money', 'stamina', 'stone',
  'tech_book',
]);

function stemUrl(stem: string): string {
  return resolvePublicAssetUrl(`/assets/p7/items/${stem}.webp`);
}

function normalizeTreasureKey(raw: string): string {
  return raw.trim().toLowerCase().replace(/^currency:/, '');
}

/** 将原版英文 treasure_type / currencyId / 材料键翻译为中文名称。 */
export function translateTreasureKey(raw?: string | null): string {
  if (!raw) return '奖励';
  const trimmed = raw.trim();
  const lower = normalizeTreasureKey(trimmed);
  if (lower.startsWith('god_element:')) {
    return `神性元素·${trimmed.slice('god_element:'.length)}`;
  }
  if (/^rune\d+$/.test(lower)) {
    return `符石 #${lower.slice(4)}`;
  }
  const hit = TREASURE_KIND_META[lower];
  if (hit) return hit.label;
  return trimmed;
}

/** 将原版英文 treasure_type / currencyId / itemId 解析为升级版 p7/items 图标 URL（无匹配时返回 null）。 */
export function getTreasureIconUrl(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const lower = normalizeTreasureKey(trimmed);
  if (!lower) return null;
  const hit = TREASURE_KIND_META[lower];
  if (hit?.iconStem) return stemUrl(hit.iconStem);
  if (KNOWN_DIRECT_STEM_SET.has(lower)) return stemUrl(lower);
  const runeMatch = /^rune(\d+)$/.exec(lower);
  if (runeMatch) {
    const id = Number(runeMatch[1]);
    if (Number.isInteger(id) && id >= 1 && id <= 90) return stemUrl(`rune${id}`);
  }
  if (/^item\d+$/.test(lower)) {
    return stemUrl(lower);
  }
  if (lower.startsWith('item_') || lower.startsWith('icon_item_')) {
    return getItemIconUrl(trimmed);
  }
  return null;
}

/** 根据 Reward 类型或物品 ID 解析升级图标 URL。 */
export function getRewardIconUrl(reward: Pick<Reward, 'type' | 'itemId' | 'currencyId'>): string | null {
  if (reward.type === 'ITEM' && reward.itemId) {
    return getTreasureIconUrl(reward.itemId) ?? getItemIconUrl(reward.itemId);
  }
  if (reward.type === 'CURRENCY' && reward.currencyId) {
    return getTreasureIconUrl(reward.currencyId);
  }
  if (reward.type === 'STAMINA') {
    return stemUrl('stamina');
  }
  return null;
}

function inferQuality(reward: Pick<Reward, 'type' | 'currencyId' | 'itemId'>): ItemQuality {
  if (reward.type === 'GOLD') return 'GOLD';
  const key = (reward.currencyId ?? reward.itemId ?? '').toLowerCase();
  if (key.includes('red') || key.includes('divine') || key.includes('high_stone')) return 'RED';
  if (key.includes('orange') || key.includes('diamond') || key.includes('ladder_gift')) return 'GOD';
  if (key.includes('purple') || key.includes('relic') || key.includes('dark_iron')) return 'PURPLE';
  if (key.includes('blue') || key.includes('rune') || key.includes('stone')) return 'BLUE';
  return 'GOLD';
}

/** 将服务端 Reward 转换为 RewardIconRow 可直接渲染的带图槽项。 */
export function rewardToDisplayItem(reward: Reward, index = 0): RewardDisplayItem {
  const rawLabel =
    reward.type === 'CURRENCY'
      ? (reward.currencyLabel ?? (reward.currencyId ? translateTreasureKey(reward.currencyId) : REWARD_TYPE_LABELS.CURRENCY))
      : reward.type === 'ITEM'
        ? (reward.itemId ? translateTreasureKey(reward.itemId) : REWARD_TYPE_LABELS.ITEM)
        : (REWARD_TYPE_LABELS[reward.type] ?? reward.type);
  const label = translateTreasureKey(rawLabel);
  const imageSrc = getRewardIconUrl(reward) ?? undefined;
  return {
    key: `${reward.type}:${reward.itemId ?? reward.currencyId ?? index}:${index}`,
    label,
    quantity: reward.amount,
    quality: inferQuality(reward),
    imageSrc,
    type: reward.type,
  };
}

export function rewardsToDisplayItems(rewards: readonly Reward[]): RewardDisplayItem[] {
  return rewards.map((r, i) => rewardToDisplayItem(r, i));
}

/** WP10 护符升级图标：public/assets/p7/items/hufu<quality>_<slot>.webp（2..5 × 1..4）。 */
export function getWp10AmuletIconUrl(quality: number, slot: number): string {
  const q = Math.min(5, Math.max(2, Math.floor(quality) || 2));
  const s = Math.min(4, Math.max(1, ((Math.floor(slot) - 1) % 4) + 1));
  return stemUrl(`hufu${q}_${s}`);
}

/** WP10 宝石升级图标：public/assets/p7/items/baoshi<quality>_<type>.webp（2..5 × 1..7）。 */
export function getWp10GemIconUrl(quality: number, gemType: number): string {
  const q = Math.min(5, Math.max(2, Math.floor(quality) || 2));
  const t = Math.min(7, Math.max(1, ((Math.floor(gemType) - 1) % 7) + 1));
  return stemUrl(`baoshi${q}_${t}`);
}

/** WP10 符石升级图标：public/assets/p7/items/rune<templateId>.webp（1..90）。 */
export function getWp10RuneIconUrl(templateId: number): string {
  const id = Math.min(90, Math.max(1, Math.floor(templateId) || 1));
  return stemUrl(`rune${id}`);
}

/** WP10 法宝升级图标：沿用原版 item = icon / 2 规则。 */
export function getWp10ArtifactIconUrl(iconId?: number | null): string {
  if (typeof iconId === 'number' && Number.isFinite(iconId) && iconId > 0) {
    return getArtifactIconUrl(iconId);
  }
  return stemUrl('relic');
}

/** WP10 装备升级图标：走 p7-assets 精确模板映射。 */
export function getWp10EquipIconUrl(templateId: string): string {
  return getItemIconUrl(templateId);
}
