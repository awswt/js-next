/**
 * Phase 9.5 WP12：珍宝图鉴/拼图、解锁预告、变强指引、名言/战斗引导、剧情触发器、
 * 主城建筑/事件/巡查/翻牌/好友主城交互的确定性纯函数（前后端共用）。
 *
 * 所有数值来源均为 `data/tables/seed/wp12-content.json` 的原版配置行；
 * 本文件只做规则演算，不做任何 I/O。
 */
import type { Reward } from '../schemas/tables.schema.js';
import { wp10InstanceRewardCurrencyId } from './wp10-instance-rewards.js';
import type {
  Wp12AreaPatrolBonus,
  Wp12Building,
  Wp12BuildingArea,
  Wp12BuildingHarvest,
  Wp12BuildingHarvestTreasure,
  Wp12BuildingInteractDrop,
  Wp12BuildingProduct,
  Wp12BuildingUpgrade,
  Wp12CityEvent,
  Wp12CityEventBranch,
  Wp12CityEventResult,
  Wp12CityEventReward,
  Wp12CityEventStage,
  Wp12FlipKind,
  Wp12GuideTarget,
  Wp12LooseRow,
  Wp12NewbieHelp,
  Wp12PatrolEvent,
  Wp12PuzzleParams,
  Wp12PuzzleTemplate,
  Wp12PuzzleTreasure,
  Wp12ScenarioTrigger,
  Wp12SectionBinding,
  Wp12SpecialCard,
  Wp12SystemTip,
  Wp12TipIcon,
  Wp12TreasureKind,
  Wp12TriggerType,
  Wp12LevelScenario,
  Wp12Quote,
  Wp12UnlockTipView,
} from '../schemas/wp12-content.schema.js';

/** 翻牌每日免费槽位（对应 3 个特殊牌槽位）。 */
export const WP12_FLIP_DAILY_FREE_SLOTS = 3;
/** 翻牌每日可额外购买槽位上限。 */
export const WP12_FLIP_DAILY_BUY_LIMIT = 3;
/** 第 n 次购买翻牌槽位的铜钱单价基数（线性递增）。 */
export const WP12_FLIP_BUY_COST_BASE = 2000;

export interface Wp12UnmappedReward {
  treasureType: number;
  name: string;
  amount: number;
}

export interface Wp12RewardBundle {
  rewards: Reward[];
  unmapped: Wp12UnmappedReward[];
}

/* -------------------------------------------------------------------------- */
/* 原版奖励语义映射                                                            */
/* -------------------------------------------------------------------------- */

const TREASURE_KIND_TO_REWARD: Readonly<Record<string, Reward['type']>> = Object.freeze({
  money: 'COPPER',
  gold: 'GOLD',
  mana: 'SPIRIT',
  stamina: 'STAMINA',
  experience: 'PLAYER_EXP',
  friend_point: 'FRIENDSHIP',
});

export type OriginalTreasureRewardSpec =
  | {
      readonly type: 'COPPER' | 'GOLD' | 'SPIRIT' | 'STAMINA' | 'FRIENDSHIP' | 'PLAYER_EXP';
    }
  | { readonly type: 'CURRENCY'; readonly currencyId: string; readonly currencyLabel: string }
  | { readonly type: 'PROGRESS'; readonly currencyId: string; readonly currencyLabel: string }
  | { readonly type: 'ITEM'; readonly itemId: string; readonly label: string };

const WALLET = (type: Exclude<OriginalTreasureRewardSpec['type'], 'CURRENCY' | 'PROGRESS' | 'ITEM'>) => ({ type });
const CURRENCY = (currencyId: string, currencyLabel: string) => ({
  type: 'CURRENCY' as const,
  currencyId,
  currencyLabel,
});
const PROGRESS = (currencyId: string, currencyLabel: string) => ({
  type: 'PROGRESS' as const,
  currencyId,
  currencyLabel,
});
const ITEM = (itemId: string, label: string) => ({ type: 'ITEM' as const, itemId, label });

/**
 * 原版 `treasure_types`（1..99）与本项目已引用的扩展资源号（102..198）的完整可落库映射。
 * - 基础资源落现有钱包；
 * - 扩展资源落 `wp7_player_currencies`（战魂/圣魂由 applyRewards 路由到主角货币表）；
 * - 音效之外的实体道具只指向 items.json 内真实存在且可堆叠的道具。
 * 新表若引用未登记资源号，构建阶段由审计脚本与单测直接失败，禁止静默丢弃。
 */
export const ORIGINAL_TREASURE_REWARD_SPECS: Readonly<Record<number, OriginalTreasureRewardSpec>> = Object.freeze({
  1: CURRENCY('skill', '技能'),
  2: CURRENCY('speciality', '特技'),
  3: CURRENCY(wp10InstanceRewardCurrencyId('equipment'), '装备'),
  4: WALLET('COPPER'),
  5: WALLET('SPIRIT'),
  6: CURRENCY('practice', '战魂'),
  7: WALLET('GOLD'),
  8: WALLET('PLAYER_EXP'),
  9: ITEM('item_consumable_spirit_food', '灵兽仙果'),
  10: ITEM('item_mat_enhance_stone', '强化石'),
  11: WALLET('STAMINA'),
  12: CURRENCY('energy', '活力'),
  13: CURRENCY('relic', '文物古籍'),
  14: CURRENCY('jewel', '珠宝'),
  15: CURRENCY('jade', '火玉'),
  16: CURRENCY('iron', '铁'),
  17: CURRENCY('glass', '琉璃'),
  18: CURRENCY('reputation', '声望'),
  19: CURRENCY('nation_reputation', '军衔值'),
  20: CURRENCY('army_type', '兵种'),
  21: CURRENCY('nation_contribution', '战功'),
  22: CURRENCY('reforge', '灵石'),
  23: CURRENCY('guild_contribution', '同盟贡献'),
  24: CURRENCY('weapon_material', '武器矿石'),
  25: CURRENCY('weapon_soul', '武器木'),
  26: CURRENCY('weapon_gem', '武器宝石'),
  27: CURRENCY('armor_material', '盔甲矿石'),
  28: CURRENCY('armor_soul', '盔甲木'),
  29: CURRENCY('armor_gem', '盔甲宝石'),
  30: CURRENCY('stone', '铭石'),
  31: CURRENCY('food_demand', '食物民需'),
  32: CURRENCY('goods_demand', '日用品民需'),
  33: CURRENCY('magic_demand', '魔法物品民需'),
  34: CURRENCY('stone_demand', '铭石民需'),
  35: CURRENCY('guild_exp', '同盟经验'),
  36: CURRENCY(wp10InstanceRewardCurrencyId('artifact'), '法宝'),
  37: CURRENCY('enchant_pick', '银采石镐'),
  38: CURRENCY('soul_blue', '蓝魂'),
  39: CURRENCY('soul_purple', '紫魂'),
  40: CURRENCY('soul_orange', '橙魂'),
  41: CURRENCY('soul_red', '红魂'),
  42: CURRENCY(wp10InstanceRewardCurrencyId('gem'), '宝石'),
  43: CURRENCY(wp10InstanceRewardCurrencyId('amulet'), '护符'),
  44: CURRENCY('formation_slots', '出阵人数'),
  45: CURRENCY('gem_shard', '宝石碎片'),
  46: CURRENCY('gem_essence', '宝石精华'),
  47: CURRENCY('skill_point', '技能点'),
  48: CURRENCY('fruit1', '虬龙珠'),
  49: CURRENCY('fruit2', '蛟龙珠'),
  50: CURRENCY('fruit3', '青龙珠'),
  51: CURRENCY('fruit4', '黑龙珠'),
  52: CURRENCY('fruit5', '黄龙珠'),
  53: CURRENCY('spirit_skill', '灵兽技能'),
  54: CURRENCY(wp10InstanceRewardCurrencyId('gem'), '特殊宝石'),
  55: CURRENCY('spirit_skill_money', '灵兽技能碎片'),
  56: CURRENCY('hero_token', '英雄帖'),
  57: ITEM('item_mat_xuantie', '玄铁'),
  58: CURRENCY('skytower_stamina', '八卦体力'),
  59: CURRENCY('nation_resource', '战略资源'),
  60: CURRENCY(wp10InstanceRewardCurrencyId('rune'), '符石'),
  61: CURRENCY('diamond', '金钻'),
  62: CURRENCY('anecdote_hero_times', '英雄挑战次数'),
  63: CURRENCY('high_stone', '高阶铭石'),
  64: CURRENCY('building_drawing', '建造图纸'),
  65: CURRENCY('building_material', '建材'),
  66: WALLET('FRIENDSHIP'),
  67: CURRENCY('friend_exp', '友情经验'),
  68: CURRENCY('honor_point', '荣誉点'),
  69: CURRENCY('tech_book', '兵书残卷'),
  70: CURRENCY('assault_score', '征讨积分'),
  71: CURRENCY('assault_stamina', '征讨体力'),
  72: CURRENCY('coupon', '抵扣券'),
  73: CURRENCY('lottery_ticket', '抽奖券'),
  74: CURRENCY('dragon_soul', '龙灵'),
  75: CURRENCY('spirit_essence_blue', '蓝色精魄'),
  76: CURRENCY('spirit_essence_purple', '紫色精魄'),
  77: CURRENCY('spirit_essence_orange', '橙色精魄'),
  78: CURRENCY('craft_point', '争霸积分'),
  79: CURRENCY('craft_bet_point', '争霸竞猜积分'),
  80: CURRENCY('rescue_token_green', '绿色信物'),
  81: CURRENCY('rescue_token_blue', '蓝色信物'),
  82: CURRENCY('rescue_token_purple', '紫色信物'),
  83: CURRENCY('rescue_token_orange', '橙色信物'),
  84: CURRENCY(wp10InstanceRewardCurrencyId('amulet'), '特殊护符'),
  85: CURRENCY('random_rune', '随机符石'),
  86: CURRENCY('laketemple_stamina', '兑泽寺体力'),
  87: CURRENCY('laketemple_point', '兑泽积分'),
  88: CURRENCY('amulet_forge_tool', '天工宝具'),
  89: CURRENCY('spirit_exp', '灵兽经验'),
  90: CURRENCY('god_list_slot', '封神位'),
  91: CURRENCY('god_list_element', '神性'),
  92: CURRENCY('general_public_exp', '将星录经验'),
  93: CURRENCY('formation_set', '洛书'),
  94: CURRENCY('divine_soul', '圣魂'),
  95: CURRENCY('general_card', '将领卡牌'),
  96: CURRENCY('general_seal', '将印'),
  97: CURRENCY('avatar', '头像'),
  98: CURRENCY('card_lottery_ticket', '将令'),
  99: CURRENCY('ladder_gift', '神赐'),
  100: CURRENCY('treasure_100', '星辉玉屑'),
  102: CURRENCY('treasure_102', '青莲灵露'),
  104: CURRENCY('treasure_104', '玄霜精粹'),
  106: CURRENCY('treasure_106', '紫霄神符'),
  108: CURRENCY('treasure_108', '赤焰神晶'),
  110: CURRENCY('treasure_110', '沧溟玉简'),
  114: CURRENCY('treasure_114', '天机令羽'),
  120: CURRENCY('treasure_120', '琉璃宝匣'),
  122: CURRENCY('event_token', '活动代币'),
  126: CURRENCY('event_points', '活动积分'),
  128: CURRENCY('spirit_training_material', '灵兽培养材料'),
  130: CURRENCY('treasure_130', '太虚星砂'),
  132: CURRENCY('treasure_132', '苍穹灵珀'),
  134: CURRENCY('spirit_training_material_advanced', '高阶灵兽材料'),
  138: CURRENCY('advanced_material', '高级材料'),
  144: CURRENCY('treasure_144', '乾坤玄铁'),
  146: CURRENCY('login_token', '每日登录信物'),
  148: CURRENCY('spirit_dragon_soul', '龙灵'),
  150: CURRENCY('spirit_essence_blue_ascend', '蓝精魄'),
  152: CURRENCY('spirit_essence_purple_ascend', '紫精魄'),
  154: CURRENCY('spirit_essence_orange_ascend', '橙精魄'),
  168: CURRENCY('treasure_168', '瑶池仙露'),
  176: CURRENCY('treasure_176', '白虎战印'),
  180: CURRENCY('treasure_180', '朱雀灵羽'),
  182: CURRENCY('treasure_182', '玄武重甲印'),
  184: CURRENCY('treasure_184', '青龙精魄'),
  188: CURRENCY('treasure_188', '鸿蒙星髓'),
  190: CURRENCY('treasure_190', '封神玉牒'),
  196: CURRENCY('treasure_196', '九天仙帛'),
  198: CURRENCY('treasure_198', '太乙神砂'),
  254: PROGRESS('premium_quest_progress', '精彩活动任务进度'),
});

/**
 * 原版 `_Treasure.make` 的空奖励哨兵：`award_treasure=255` / `need_treasure=255` 只表示“无道具/无需扣除”，
 * 不发放任何奖励，也不是可入账钱包（`PremiumUI.cs _Treasure.make` 对 255 直接 return）。
 * ref: docs/REMAINING-PARITY-AND-BACKLOG-v2.md §4.2 / P-02
 */
export const EMPTY_TREASURE_REWARD_SENTINEL = 255;

const AWARD_KIND_TO_TREASURE: Readonly<Record<string, number>> = Object.freeze({
  灵气: 5,
  体力: 11,
  钱币: 4,
  历练: 8,
  强化石: 10,
  // 原版 NationDailyQuestUI.cs:464 / NationUI.cs:2319 固定走 treasure_type=19 (nation_reputation)
  国家威望: 19,
  // 原版 treasure_types[23] guild_contribution（quests.id=65 明示门派宝物消费同盟贡献）
  门派贡献: 23,
  铭石: 30,
});

/** 巡查奖励名是否映射到原版已登记的 treasure_type（不自行发明特训符或黑市触发器映射）。 */
export function isPatrolAwardKindMapped(awardKind: string): boolean {
  const treasureType = AWARD_KIND_TO_TREASURE[awardKind.trim()];
  return treasureType !== undefined && ORIGINAL_TREASURE_REWARD_SPECS[treasureType] !== undefined;
}

/** 仅原表带正权重且双分支奖励均有原版 treasure_type 映射的巡查事件可进入随机抽取池。 */
export function isPatrolEventSupported(event: Wp12PatrolEvent): boolean {
  return (
    (event.weight ?? 0) > 0 &&
    isPatrolAwardKindMapped(event.awardKind1) &&
    isPatrolAwardKindMapped(event.awardKind2)
  );
}

/** 按原版 `treasure_types.name` 还原到可入账的 Reward 类型；无法一一对应的返回 null。 */
export function mapOriginalTreasureKindName(name: string): Reward['type'] | null {
  return TREASURE_KIND_TO_REWARD[name.trim()] ?? null;
}

export function findTreasureKind(
  kinds: readonly Wp12TreasureKind[],
  treasureType: number,
): Wp12TreasureKind | null {
  return kinds.find((item) => item.id === treasureType) ?? null;
}

/** 将原版资源号解析为可真实入账的 Reward；未登记编号返回 null，由调用方 fail-loud。 */
export function resolveOriginalTreasureReward(treasureType: number, amount: number): Reward | null {
  const safeAmount = Math.floor(Number.isFinite(amount) ? amount : 0);
  if (safeAmount <= 0) return null;
  const spec = ORIGINAL_TREASURE_REWARD_SPECS[treasureType];
  if (!spec) return null;
  if (spec.type === 'PROGRESS') return null;
  if (spec.type === 'CURRENCY') {
    return {
      type: 'CURRENCY',
      currencyId: spec.currencyId,
      currencyLabel: spec.currencyLabel,
      amount: safeAmount,
    };
  }
  if (spec.type === 'ITEM') return { type: 'ITEM', itemId: spec.itemId, amount: safeAmount };
  return { type: spec.type, amount: safeAmount };
}

/**
 * 将原版 `(treasure_type, amount)` 转换为可入账奖励。
 * 正常 seed 引用的全部资源号必须命中映射；未知编号直接抛错，禁止静默记空账。
 */
export function grantOriginalTreasure(
  kinds: readonly Wp12TreasureKind[],
  treasureType: number,
  amount: number,
): Wp12RewardBundle {
  // ref: PremiumUI.cs `_Treasure.make` prize==255 直接 return：空奖励哨兵不发放任何道具也不报错。
  if (treasureType === EMPTY_TREASURE_REWARD_SENTINEL) return { rewards: [], unmapped: [] };
  if (!Number.isFinite(amount) || amount <= 0) return { rewards: [], unmapped: [] };
  const reward = resolveOriginalTreasureReward(treasureType, amount);
  if (!reward) {
    const kind = findTreasureKind(kinds, treasureType);
    const name = kind?.name ?? `treasure_${treasureType}`;
    const spec = ORIGINAL_TREASURE_REWARD_SPECS[treasureType];
    if (spec?.type === 'PROGRESS') {
      throw new RangeError(`原版资源类型 ${treasureType}（${name}）是只读进度键，禁止作为货币发放`);
    }
    throw new RangeError(`原版资源类型 ${treasureType}（${name}）尚未映射，拒绝静默发空奖`);
  }
  return { rewards: [reward], unmapped: [] };
}

/** 合并多组奖励包（同类 Reward 累加；unmapped 按 type+name 合并）。 */
export function mergeRewardBundles(bundles: readonly Wp12RewardBundle[]): Wp12RewardBundle {
  const rewards = new Map<string, Reward>();
  const unmapped = new Map<string, Wp12UnmappedReward>();
  for (const bundle of bundles) {
    for (const reward of bundle.rewards) {
      const key =
        reward.type === 'ITEM'
          ? `ITEM:${reward.itemId ?? ''}`
          : reward.type === 'CURRENCY'
            ? `CURRENCY:${reward.currencyId ?? ''}`
            : reward.type;
      const existing = rewards.get(key);
      if (existing) existing.amount += reward.amount;
      else rewards.set(key, { ...reward });
    }
    for (const item of bundle.unmapped) {
      const key = `${item.treasureType}:${item.name}`;
      const existing = unmapped.get(key);
      if (existing) existing.amount += item.amount;
      else unmapped.set(key, { ...item });
    }
  }
  return {
    rewards: [...rewards.values()].filter((item) => item.amount > 0),
    unmapped: [...unmapped.values()].filter((item) => item.amount > 0),
  };
}

/* -------------------------------------------------------------------------- */
/* 安全算术公式求值（%l = 玩家等级）                                           */
/* -------------------------------------------------------------------------- */

/**
 * 解析原版奖励公式（如 `400+%l*200`、`4+%l/25`、`1+%l/20`）。
 * 仅支持数字、`%l`、+ - * / 与括号；结果向下取整且不小于 0。格式非法时返回 0。
 */
export function evaluateWp12Formula(formula: string, level: number): number {
  const safeLevel = Number.isFinite(level) ? Math.max(0, Math.floor(level)) : 0;
  const src = formula.replace(/\s+/g, '');
  if (!src) return 0;
  let pos = 0;
  const peek = (): string => src[pos] ?? '';

  function parseExpr(): number {
    let value = parseTerm();
    while (peek() === '+' || peek() === '-') {
      const op = src[pos];
      pos += 1;
      const right = parseTerm();
      value = op === '+' ? value + right : value - right;
    }
    return value;
  }
  function parseTerm(): number {
    let value = parseFactor();
    while (peek() === '*' || peek() === '/') {
      const op = src[pos];
      pos += 1;
      const right = parseFactor();
      value = op === '*' ? value * right : right === 0 ? 0 : value / right;
    }
    return value;
  }
  function parseFactor(): number {
    const ch = peek();
    if (ch === '(') {
      pos += 1;
      const value = parseExpr();
      if (peek() === ')') pos += 1;
      return value;
    }
    if (ch === '-') {
      pos += 1;
      return -parseFactor();
    }
    if (src.startsWith('%l', pos)) {
      pos += 2;
      return safeLevel;
    }
    const matched = /^\d+(?:\.\d+)?/.exec(src.slice(pos));
    if (!matched) throw new Error('invalid formula');
    pos += matched[0].length;
    return Number(matched[0]);
  }

  try {
    const result = parseExpr();
    if (pos !== src.length || !Number.isFinite(result)) return 0;
    return Math.max(0, Math.floor(result));
  } catch {
    return 0;
  }
}

/* -------------------------------------------------------------------------- */
/* 确定性加权抽取（roll ∈ [0, 1)）                                             */
/* -------------------------------------------------------------------------- */

export function pickWeightedIndex(weights: readonly number[], roll: number): number {
  if (weights.length === 0) return -1;
  const safe = weights.map((w) => (Number.isFinite(w) && w > 0 ? w : 0));
  const total = safe.reduce((sum, w) => sum + w, 0);
  if (total <= 0) return 0;
  const normalized = Math.min(Math.max(roll, 0), 0.999999999999);
  const target = normalized * total;
  let cursor = 0;
  for (let i = 0; i < safe.length; i += 1) {
    cursor += safe[i] ?? 0;
    if (target < cursor) return i;
  }
  return safe.length - 1;
}

/** 把 `ctx.nextSeed()` 的 uint32 种子映射为 [0,1) 的确定性随机数。 */
export function seedToRoll(seed: number): number {
  if (!Number.isFinite(seed)) return 0;
  const uint = Math.abs(Math.trunc(seed)) % 0x1_0000_0000;
  return uint / 0x1_0000_0000;
}

/* -------------------------------------------------------------------------- */
/* 珍宝图鉴 / 拼图                                                             */
/* -------------------------------------------------------------------------- */

export function calcPuzzleDrawCost(params: Wp12PuzzleParams, currency: 'COPPER' | 'GOLD'): number {
  return currency === 'COPPER' ? params.cost : params.goldCost;
}

/** 抽中权重：quality × saleRate（均为 0 时最低权重 1）。 */
export function weighPuzzleTemplates(templates: readonly Wp12PuzzleTemplate[]): number[] {
  return templates.map((tpl) => Math.max(1, tpl.quality) * Math.max(1, tpl.saleRate));
}

export function resolveCodexProgress(
  templates: readonly Wp12PuzzleTemplate[],
  ownedPieces: Readonly<Record<string, number>>,
): { pieces: Record<string, number>; unlockedIds: number[]; completedCount: number } {
  const pieces: Record<string, number> = {};
  const unlockedIds: number[] = [];
  for (const tpl of templates) {
    const owned = Math.max(0, Math.min(tpl.size, Math.floor(ownedPieces[String(tpl.id)] ?? 0)));
    pieces[String(tpl.id)] = owned;
    if (owned >= tpl.size) unlockedIds.push(tpl.id);
  }
  return { pieces, unlockedIds, completedCount: unlockedIds.length };
}

export interface Wp12CodexDrawOutcome {
  template: Wp12PuzzleTemplate;
  pieces: number;
  unlockedNow: boolean;
  duplicate: boolean;
}

/**
 * 单次拼图抽取：指定模板或按权重随机；满片后重复抽取不在加片，标记 duplicate。
 * roll 必须是 [0,1) 的确定性随机数（服务端由 ctx.nextSeed() 生成）。
 */
export function evaluateCodexDraw(
  templates: readonly Wp12PuzzleTemplate[],
  ownedPieces: Readonly<Record<string, number>>,
  templateId: number | undefined,
  roll: number,
): Wp12CodexDrawOutcome | null {
  if (templates.length === 0) return null;
  let template: Wp12PuzzleTemplate | undefined;
  if (templateId !== undefined) {
    template = templates.find((tpl) => tpl.id === templateId);
  } else {
    const index = pickWeightedIndex(weighPuzzleTemplates(templates), roll);
    template = templates[index];
  }
  if (!template) return null;
  const owned = Math.max(0, Math.floor(ownedPieces[String(template.id)] ?? 0));
  if (owned >= template.size) {
    return { template, pieces: owned, unlockedNow: false, duplicate: true };
  }
  const next = owned + 1;
  return { template, pieces: next, unlockedNow: next >= template.size, duplicate: false };
}

/**
 * 图鉴珍宝里程碑：按原版 `puzzle_treasures.id` 顺序作为解锁档位（完成 id 个拼图解锁第 id 档）。
 */
export function resolveCodexRewardTiers(
  treasures: readonly Wp12PuzzleTreasure[],
  completedCount: number,
  claimedIds: readonly number[] = [],
): { id: number; requiredCompleted: number; unlocked: boolean; claimed: boolean }[] {
  const claimed = new Set(claimedIds);
  return treasures.map((treasure) => ({
    id: treasure.id,
    requiredCompleted: treasure.id,
    unlocked: completedCount >= treasure.id,
    claimed: claimed.has(treasure.id),
  }));
}

/**
 * R4 / WP12 拼图向统一战力管道输出的纯贡献事实。
 *
 * 这里不自行解释 `treasure_type/param0/param1`，避免与 R3 的统一属性口径分叉。
 * R3 的 `cityPuzzle` 来源可直接消费此对象，把已完成模板映射为
 * `Wp10PropertyAttributeBonuses`；未完成模板不会出现在 entries 中。
 */
export interface Wp12PuzzleBonusContributionEntry {
  templateId: number;
  quality: number;
  size: number;
  saleRate: number;
  treasureType?: number;
  param0?: number;
  param1?: number;
}

export interface Wp12PuzzleBonusContribution {
  source: 'cityPuzzle';
  completedCount: number;
  completedTemplateIds: number[];
  entries: Wp12PuzzleBonusContributionEntry[];
}

export function resolveWp12PuzzleBonusContribution(
  templates: readonly Wp12PuzzleTemplate[],
  ownedPieces: Readonly<Record<string, number>>,
): Wp12PuzzleBonusContribution {
  const progress = resolveCodexProgress(templates, ownedPieces);
  const completed = new Set(progress.unlockedIds);
  const entries = templates
    .filter((template) => completed.has(template.id))
    .slice()
    .sort((left, right) => left.id - right.id)
    .map((template) => {
      const entry: Wp12PuzzleBonusContributionEntry = {
        templateId: template.id,
        quality: template.quality,
        size: template.size,
        saleRate: template.saleRate,
      };
      if (template.treasureType !== undefined) entry.treasureType = template.treasureType;
      if (template.param0 !== undefined) entry.param0 = template.param0;
      if (template.param1 !== undefined) entry.param1 = template.param1;
      return entry;
    });
  return {
    source: 'cityPuzzle',
    completedCount: progress.completedCount,
    completedTemplateIds: progress.unlockedIds.slice().sort((left, right) => left - right),
    entries,
  };
}

/* -------------------------------------------------------------------------- */
/* 解锁预告 / 变强指引 / 名言 / 战斗内引导                                      */
/* -------------------------------------------------------------------------- */

export function resolveUnlockTips(
  tips: readonly Wp12SystemTip[],
  icons: readonly Wp12TipIcon[],
  playerLevel: number,
  seenTipIds: readonly number[] = [],
): { tips: Wp12UnlockTipView[]; nextTip: Wp12UnlockTipView | null } {
  const seen = new Set(seenTipIds);
  const sorted = [...tips].sort((a, b) => a.level - b.level || a.id - b.id);
  const views: Wp12UnlockTipView[] = sorted.map((tip) => {
    const icon = icons.find((item) => item.idIcon === tip.tipType) ?? null;
    const view: Wp12UnlockTipView = {
      id: tip.id,
      desc: tip.desc,
      level: tip.level,
      tipType: tip.tipType,
      icon: icon?.name ?? null,
      iconTex: icon?.texname ?? null,
      unlocked: playerLevel >= tip.level,
      seen: seen.has(tip.id),
    };
    if (tip.param !== undefined) view.param = tip.param;
    if (tip.chapter !== undefined) view.chapter = tip.chapter;
    if (tip.chapterPoint !== undefined) view.chapterPoint = tip.chapterPoint;
    if (tip.idCampaign !== undefined) view.idCampaign = tip.idCampaign;
    if (tip.idTroop !== undefined) view.idTroop = tip.idTroop;
    if (tip.idSkill !== undefined) view.idSkill = tip.idSkill;
    return view;
  });
  const nextTip = views.find((item) => !item.unlocked) ?? null;
  return { tips: views, nextTip };
}

const HELP_UI_TO_TARGET: Readonly<Record<string, Wp12GuideTarget>> = Object.freeze({
  CharacterUI: 'hero-stage',
  TrainingUI: 'roster',
  EquipmentUI: 'equipment',
  TechnologyUI: 'growth',
  CharacterTrainUI: 'growth',
  ArmyPeiyangUI: 'roster',
  EquipmentHhUI: 'equipment',
  EquipmentHcUI: 'equipment',
  CapitalUI: 'building',
  CampaignUI: 'campaign',
  ManaGatherUI: 'adventure',
  PartolUI: 'adventure',
  ArenaUI: 'arena',
  ResourceUI: 'adventure',
  FactionUI: 'social',
  QuestEmUI: 'adventure',
  AreaUI: 'adventure',
  AllianceUI: 'social',
  QuestAcUI: 'adventure',
  HeavenUI: 'adventure',
});

export const WP12_GUIDE_TARGET_LABELS: Readonly<Record<Wp12GuideTarget, string>> = Object.freeze({
  roster: '将谱图鉴',
  'hero-stage': '武将殿',
  equipment: '装备强化',
  growth: '星灵科技',
  formation: '排兵布阵',
  recruit: '聚贤馆',
  campaign: '征战天下',
  adventure: '历练奇遇',
  arena: '神将榜',
  social: '仙缘礼册',
  building: '主城建设',
});

/** 把原版 newbie_helps.ui 映射为前端可跳转模块；未命中的归入主城建设。 */
export function mapNewbieHelpTarget(help: Pick<Wp12NewbieHelp, 'ui' | 'category'>): {
  targetModal: Wp12GuideTarget;
  targetLabel: string;
} {
  const ui = help.ui ?? '';
  let target: Wp12GuideTarget = HELP_UI_TO_TARGET[ui] ?? 'building';
  if (ui === 'CharacterUI' && (help.category ?? 1) === 1) target = 'hero-stage';
  return { targetModal: target, targetLabel: WP12_GUIDE_TARGET_LABELS[target] };
}

export type Wp12WeakCategory = 'EQUIPMENT' | 'GROWTH' | 'FORMATION' | 'RECRUIT';

const WEAK_CATEGORY_PRIORITY: Readonly<Record<Wp12WeakCategory, readonly Wp12GuideTarget[]>> = Object.freeze({
  EQUIPMENT: ['equipment', 'roster', 'formation'],
  GROWTH: ['growth', 'hero-stage', 'formation'],
  FORMATION: ['formation', 'campaign', 'hero-stage'],
  RECRUIT: ['recruit', 'roster', 'formation'],
});

/** 将 24 条变强指引映射为带跳转目标的视图，按原版 sort 排序。 */
export function buildGrowthGuideViews(helps: readonly Wp12NewbieHelp[]): (Wp12NewbieHelp & {
  targetModal: Wp12GuideTarget;
  targetLabel: string;
})[] {
  return [...helps]
    .sort((a, b) => a.sort - b.sort || a.id - b.id)
    .map((help) => ({ ...help, ...mapNewbieHelpTarget(help) }));
}

/**
 * 推荐变强指引：按战败/短板类别优先相关模块，再按原版 sort；固定最多 4 条供战败弹窗一键跳转。
 */
export function recommendGrowthGuides(
  helps: readonly Wp12NewbieHelp[],
  context: { weakest?: Wp12WeakCategory; limit?: number } = {},
): Wp12NewbieHelp[] {
  const limit = Math.max(1, Math.floor(context.limit ?? 4));
  const priority = context.weakest ? WEAK_CATEGORY_PRIORITY[context.weakest] : [];
  const rankOf = (help: Wp12NewbieHelp): number => {
    const index = priority.indexOf(mapNewbieHelpTarget(help).targetModal);
    return index === -1 ? priority.length + 1 : index;
  };
  return [...helps]
    .sort((a, b) => rankOf(a) - rankOf(b) || a.sort - b.sort || a.id - b.id)
    .slice(0, limit);
}

export const WP12_NEW_HINT_LABELS: Readonly<Record<string, string>> = Object.freeze({
  new_formation: '新阵型开放',
  new_armytype: '新兵种开放',
  new_skill: '新战技开放',
  new_general: '新将领',
  new_special_gen: '特殊神将',
  new_page_blue: '蓝将篇章',
  new_page_purple: '紫将篇章',
  new_page_orange: '橙将篇章',
});

export function formatNewHintLabel(key: string): string {
  return WP12_NEW_HINT_LABELS[key] ?? key;
}

/** 按确定性种子轮播 49 条原版名言（加载页可用 seedToRoll 生成 roll）。 */
export function rotateQuotes(quotes: readonly Wp12Quote[], seed: number): Wp12Quote | null {
  if (quotes.length === 0) return null;
  const index = pickWeightedIndex(
    quotes.map(() => 1),
    seedToRoll(seed),
  );
  return quotes[index] ?? null;
}

/** 清洗对白中的 `#me` 占位符为当前主角名。 */
export function formatWp12GuideText(text: string, playerName = '云策'): string {
  return text.replaceAll('#me', playerName.trim() || '云策');
}

/** 战斗内/场景教学引导：取带 tutorial / guide / newbie / wiki 触发器的原版段落。 */
export function buildBattleGuides(
  bindings: readonly Wp12SectionBinding[],
  playerName = '云策',
  limit = 12,
): { sectionId: number; scenarioId: number; triggerTypes: Wp12TriggerType[]; text: string }[] {
  const guideTriggers = new Set<Wp12TriggerType>(['tutorial', 'guide', 'newbie', 'wiki']);
  const out: { sectionId: number; scenarioId: number; triggerTypes: Wp12TriggerType[]; text: string }[] = [];
  const seen = new Set<number>();
  for (const binding of [...bindings].sort((a, b) => a.sectionId - b.sectionId)) {
    if (seen.has(binding.sectionId)) continue;
    const hit = [...new Set(binding.triggers.map((token) => token.triggerType))].filter((type) =>
      guideTriggers.has(type),
    );
    if (hit.length === 0) continue;
    seen.add(binding.sectionId);
    out.push({
      sectionId: binding.sectionId,
      scenarioId: binding.scenarioId,
      triggerTypes: hit,
      text: formatWp12GuideText(binding.content, playerName),
    });
    if (out.length >= limit) break;
  }
  return out;
}

/* -------------------------------------------------------------------------- */
/* 剧情 11 触发器                                                              */
/* -------------------------------------------------------------------------- */

export interface Wp12TriggerMatch {
  sectionIds: number[];
  scenarioIds: number[];
}

/** 在 78 段带触发器绑定的原版段落中匹配 `(triggerType, triggerKey)`。 */
export function resolveStoryTriggerAdvance(
  bindings: readonly Wp12SectionBinding[],
  triggerType: Wp12TriggerType,
  triggerKey: string,
): Wp12TriggerMatch {
  const key = triggerKey.trim();
  const sectionIds = new Set<number>();
  const scenarioIds = new Set<number>();
  for (const binding of bindings) {
    const matched = binding.triggers.some(
      (token) => token.triggerType === triggerType && token.triggerKey === key,
    );
    if (!matched) continue;
    sectionIds.add(binding.sectionId);
    scenarioIds.add(binding.scenarioId);
  }
  return {
    sectionIds: [...sectionIds].sort((a, b) => a - b),
    scenarioIds: [...scenarioIds].sort((a, b) => a - b),
  };
}

/** 按玩家等级解析 levelup 剧情节点（原版 999 为未启用占位，不触发）。 */
export function resolveLevelStoryUnlocks(
  levelScenarios: readonly Wp12LevelScenario[],
  playerLevel: number,
): Wp12LevelScenario[] {
  return levelScenarios.filter((item) => item.level < 999 && item.level <= playerLevel);
}

export function describeTriggerType(
  triggers: readonly Wp12ScenarioTrigger[],
  type: Wp12TriggerType,
): string {
  return triggers.find((item) => item.type === type)?.name ?? type;
}

/* -------------------------------------------------------------------------- */
/* 主城建筑                                                                    */
/* -------------------------------------------------------------------------- */

export function buildingOpenLevel(building: Pick<Wp12Building, 'openLevel'>): number {
  return Math.max(1, building.openLevel ?? 1);
}

export function calcAreaOpenLevel(area: Pick<Wp12BuildingArea, 'openLevel'>): number {
  return Math.max(1, area.openLevel ?? 1);
}

export function calcAreaUnlockCost(area: Pick<Wp12BuildingArea, 'openGold'>): number {
  return Math.max(0, area.openGold ?? 0);
}

export function findBuildingUpgrade(
  upgrades: readonly Wp12BuildingUpgrade[],
  buildingId: number,
  level: number,
): Wp12BuildingUpgrade | null {
  return upgrades.find((item) => item.idBuilding === buildingId && item.level === level) ?? null;
}

/** 建造（1 级）成本：building_upgrades 中该建筑的 level=1 upgrade_cost。 */
export function calcBuildingBuildCost(upgrades: readonly Wp12BuildingUpgrade[], buildingId: number): number {
  return findBuildingUpgrade(upgrades, buildingId, 1)?.upgradeCost ?? 0;
}

export interface Wp12BuildingUpgradePlan {
  nextLevel: number;
  cost: number;
  timeSec: number;
  productAddition: number;
}

export function calcBuildingUpgrade(
  upgrades: readonly Wp12BuildingUpgrade[],
  buildingId: number,
  currentLevel: number,
): Wp12BuildingUpgradePlan | null {
  const next = findBuildingUpgrade(upgrades, buildingId, currentLevel + 1);
  if (!next) return null;
  return {
    nextLevel: next.level,
    cost: next.upgradeCost,
    timeSec: next.time ?? 0,
    productAddition: next.productAddition ?? 0,
  };
}

export function calcBuildingLimit(building: Pick<Wp12Building, 'limit'>): number {
  return Math.max(1, building.limit);
}

export interface Wp12ProductOutcome extends Wp12RewardBundle {
  manaCost: number;
  durationMs: number;
}

/** building_products 单次产出：全部产出映射到真实钱包或背包道具。 */
export function calcProduceOutcome(product: Wp12BuildingProduct): Wp12ProductOutcome {
  const rewards: Reward[] = [];
  if ((product.moneyOutput ?? 0) > 0) rewards.push({ type: 'COPPER', amount: product.moneyOutput ?? 0 });
  if ((product.manaOutput ?? 0) > 0) rewards.push({ type: 'SPIRIT', amount: product.manaOutput ?? 0 });
  const outputs: Array<[number, number | undefined]> = [
    [10, product.enchantOutput],
    [9, product.spiritOutput],
    [30, product.stoneOutput],
  ];
  for (const [treasureType, amount] of outputs) {
    if ((amount ?? 0) <= 0) continue;
    const reward = resolveOriginalTreasureReward(treasureType, amount ?? 0);
    if (!reward) throw new RangeError(`建筑产出资源 ${treasureType} 尚未映射`);
    rewards.push(reward);
  }
  return {
    rewards,
    unmapped: [],
    manaCost: Math.max(0, product.manaConsume ?? 0),
    durationMs: Math.max(0, product.time) * 1000,
  };
}

/** 收获冷却：取 building_havests 中最短正数 cd（秒）；无配置返回 0。 */
export function calcHarvestCooldownSec(harvests: readonly Wp12BuildingHarvest[]): number {
  const values = harvests.map((item) => item.cd ?? 0).filter((cd) => cd > 0);
  return values.length > 0 ? Math.min(...values) : 0;
}

export function pickHarvestTreasure(
  drops: readonly Wp12BuildingHarvestTreasure[],
  buildingId: number,
  roll: number,
): Wp12BuildingHarvestTreasure | null {
  const candidates = drops.filter((item) => item.idBuilding === buildingId);
  if (candidates.length === 0) return null;
  const index = pickWeightedIndex(
    candidates.map(() => 1),
    roll,
  );
  return candidates[index] ?? null;
}

/* -------------------------------------------------------------------------- */
/* 城市事件                                                                    */
/* -------------------------------------------------------------------------- */

export function listCityEventStages(
  stages: readonly Wp12CityEventStage[],
  eventId: number,
): Wp12CityEventStage[] {
  return stages
    .filter((item) => item.idCityEvent === eventId)
    .sort((a, b) => (a.stage ?? 0) - (b.stage ?? 0) || a.id - b.id);
}

export function listCityEventBranches(
  branches: readonly Wp12CityEventBranch[],
  eventId: number,
  stageIndex: number,
): Wp12CityEventBranch[] {
  return branches
    .filter((item) => item.cityEvent === eventId && (item.stage ?? 0) === stageIndex)
    .sort((a, b) => a.id - b.id);
}

export function pickCityEvent(
  events: readonly Wp12CityEvent[],
  roll: number,
  options: { buildingGroup?: number } = {},
): Wp12CityEvent | null {
  const candidates =
    options.buildingGroup === undefined
      ? [...events]
      : events.filter((item) => item.idBuilding === options.buildingGroup);
  if (candidates.length === 0) return null;
  const index = pickWeightedIndex(
    candidates.map((item) => Math.max(1, item.randomWeight)),
    roll,
  );
  return candidates[index] ?? null;
}

export interface Wp12CityEventOutcome {
  stageCount: number;
  completed: boolean;
  score: number;
  resultScore: number;
  result: Wp12CityEventResult | null;
}

/**
 * 城市事件结算规则（由原表分值推导）：
 * - 多阶段事件按 `stage` 0..N-1 依次选择分支，分支累计分 `score`；
 * - 结算档位 = floor(累计分 / 2)（单阶段 2→1、4→2；三阶段 6→3 … 12→6，与原版 result.score 1..6 对齐）；
 * - 命中 `city_event_results.score === 结算档位`，未命中取不超过档位的最高档，最后取最低档。
 */
export function resolveCityEventOutcome(input: {
  eventId: number;
  stages: readonly Wp12CityEventStage[];
  branches: readonly Wp12CityEventBranch[];
  results: readonly Wp12CityEventResult[];
  chosenBranchIds: readonly number[];
}): Wp12CityEventOutcome {
  const stageCount = Math.max(1, listCityEventStages(input.stages, input.eventId).length);
  const completed = input.chosenBranchIds.length >= stageCount;
  let score = 0;
  for (const branchId of input.chosenBranchIds) {
    const branch = input.branches.find((item) => item.id === branchId && item.cityEvent === input.eventId);
    if (branch) score += Math.max(0, branch.score);
  }
  const resultScore = Math.floor(score / 2);
  const candidates = input.results
    .filter((item) => item.idCityEvent === input.eventId)
    .sort((a, b) => a.score - b.score || a.id - b.id);
  let result: Wp12CityEventResult | null = null;
  if (completed && candidates.length > 0) {
    const exact = candidates.find((item) => item.score === resultScore);
    if (exact) result = exact;
    else {
      const below = [...candidates].reverse().find((item) => item.score <= resultScore);
      result = below ?? candidates[0] ?? null;
    }
  }
  return { stageCount, completed, score, resultScore, result };
}

export function buildCityEventRewardBundle(
  rewards: readonly Wp12CityEventReward[],
  resultId: number,
  kinds: readonly Wp12TreasureKind[],
): Wp12RewardBundle {
  const bundles = rewards
    .filter((item) => item.idCityEventResult === resultId)
    .map((item) => grantOriginalTreasure(kinds, item.type, item.param1));
  return mergeRewardBundles(bundles);
}

/* -------------------------------------------------------------------------- */
/* 巡查                                                                        */
/* -------------------------------------------------------------------------- */

export function pickPatrolEvent(events: readonly Wp12PatrolEvent[], roll: number): Wp12PatrolEvent | null {
  const weighted = events.filter((item) => (item.weight ?? 0) > 0);
  if (weighted.length === 0) return null;
  const index = pickWeightedIndex(
    weighted.map((item) => item.weight!),
    roll,
  );
  return weighted[index] ?? null;
}

export interface Wp12PatrolReward {
  awardKind: string;
  formula: string;
  amount: number;
  bundle: Wp12RewardBundle;
}

export function calcPatrolReward(
  event: Wp12PatrolEvent,
  choice: 1 | 2,
  level: number,
): Wp12PatrolReward {
  const awardKind = choice === 1 ? event.awardKind1 : event.awardKind2;
  const formula = choice === 1 ? event.awardFormula1 : event.awardFormula2;
  const amount = evaluateWp12Formula(formula, level);
  let bundle: Wp12RewardBundle = { rewards: [], unmapped: [] };
  if (amount > 0) {
    const treasureType = AWARD_KIND_TO_TREASURE[awardKind.trim()];
    const reward = treasureType === undefined ? null : resolveOriginalTreasureReward(treasureType, amount);
    if (!reward) throw new RangeError(`巡查奖励类型 "${awardKind}" 尚未映射，拒绝静默发空奖`);
    bundle = { rewards: [reward], unmapped: [] };
  }
  return { awardKind, formula, amount, bundle };
}

export function calcAreaPatrolBonus(bonus: Wp12AreaPatrolBonus, level: number): number {
  return Math.max(0, bonus.baseValue + bonus.levelValue * Math.max(0, Math.floor(level)));
}

/* -------------------------------------------------------------------------- */
/* 灵气采集翻牌                                                                */
/* -------------------------------------------------------------------------- */

export function calcFlipBuyCost(boughtSoFar: number): number {
  return WP12_FLIP_BUY_COST_BASE * (Math.max(0, Math.floor(boughtSoFar)) + 1);
}

export function listSpecialCardsByKind(
  cards: readonly Wp12SpecialCard[],
  kind: Wp12FlipKind,
): Wp12SpecialCard[] {
  return cards.filter((item) => item.awardKind === kind).sort((a, b) => a.drawedCards - b.drawedCards || a.id - b.id);
}

function specialCardChance(card: Wp12SpecialCard, tier: 1 | 2 | 3): number {
  const raw = tier === 1 ? card.chance1 : tier === 2 ? card.chance2 : card.chance3;
  return Math.max(0, Math.min(100, raw ?? 0));
}

export interface Wp12FlipOutcome {
  card: Wp12SpecialCard;
  tier: 1 | 2 | 3;
  special: boolean;
  value: number;
  bundle: Wp12RewardBundle;
}

/**
 * 翻牌抽取规则（由 managather_specialcardss 推演）：
 * - 保底计数 `drawedSinceSpecial` 达到某档 `drawed_cards`（30/60/90）后，该档可用；
 * - 从最高可用档向下逐档掷 chance（%），命中即出特殊牌，否则落到最低档普通牌；
 * - `award_value` 用同一安全公式按玩家等级求值（mana/money/enchant 三种花色）。
 */
export function resolveSpecialCardDraw(
  cards: readonly Wp12SpecialCard[],
  kind: Wp12FlipKind,
  drawedSinceSpecial: number,
  roll: number,
  level: number,
): Wp12FlipOutcome | null {
  const tiers = listSpecialCardsByKind(cards, kind);
  if (tiers.length === 0) return null;
  const eligible = tiers.filter((card) => drawedSinceSpecial >= card.drawedCards);
  const normalized = Math.min(Math.max(roll, 0), 0.999999999999);
  for (let i = eligible.length - 1; i >= 0; i -= 1) {
    const card = eligible[i]!;
    const tier = (i + 1) as 1 | 2 | 3;
    if (normalized * 100 < specialCardChance(card, tier)) {
      const value = evaluateWp12Formula(card.awardValue, level);
      return { card, tier, special: true, value, bundle: specialCardBundle(card.awardKind, value) };
    }
  }
  const fallback = tiers[0]!;
  const value = evaluateWp12Formula(fallback.awardValue, level);
  return { card: fallback, tier: 1, special: false, value, bundle: specialCardBundle(fallback.awardKind, value) };
}

function specialCardBundle(kind: Wp12FlipKind, value: number): Wp12RewardBundle {
  if (value <= 0) return { rewards: [], unmapped: [] };
  if (kind === 'mana') return { rewards: [{ type: 'SPIRIT', amount: value }], unmapped: [] };
  if (kind === 'money') return { rewards: [{ type: 'COPPER', amount: value }], unmapped: [] };
  const reward = resolveOriginalTreasureReward(10, value);
  if (!reward) throw new RangeError('翻牌强化石奖励尚未映射');
  return { rewards: [reward], unmapped: [] };
}

/* -------------------------------------------------------------------------- */
/* 好友主城交互                                                                */
/* -------------------------------------------------------------------------- */

export function pickInteractDrop(
  drops: readonly Wp12BuildingInteractDrop[],
  buildingId: number,
  roll: number,
): Wp12BuildingInteractDrop | null {
  const candidates = drops.filter((item) => item.idBuilding === buildingId);
  if (candidates.length === 0) return null;
  const index = pickWeightedIndex(
    candidates.map((item) => Math.max(1, item.ratio)),
    roll,
  );
  return candidates[index] ?? null;
}

export function calcInteractDropBundle(
  drop: Wp12BuildingInteractDrop,
  kinds: readonly Wp12TreasureKind[],
): Wp12RewardBundle {
  return grantOriginalTreasure(kinds, drop.idTreasureType, drop.param1);
}

/* -------------------------------------------------------------------------- */
/* 其它小工具                                                                  */
/* -------------------------------------------------------------------------- */

export function resolveBuildingTypeName(
  buildingTypes: readonly Wp12LooseRow[],
  typeId: number,
): string {
  const found = buildingTypes.find((row) => row.id === typeId && typeof row.name === 'string');
  return typeof found?.name === 'string' ? found.name : `type_${typeId}`;
}
