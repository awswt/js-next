/**
 * Phase 9.5 WP12：珍宝图鉴/拼图、解锁预告、变强指引、名言/战斗引导、剧情触发器、
 * 主城建筑/事件/巡查/翻牌/好友主城交互的确定性纯函数（前后端共用）。
 *
 * 所有数值来源均为 `data/tables/seed/wp12-content.json` 的原版配置行；
 * 本文件只做规则演算，不做任何 I/O。
 */
import type { Reward } from '../schemas/tables.schema.js';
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

const AWARD_KIND_TO_REWARD: Readonly<Record<string, Reward['type']>> = Object.freeze({
  灵气: 'SPIRIT',
  体力: 'STAMINA',
  钱币: 'COPPER',
  历练: 'PLAYER_EXP',
});

/** 按原版 `treasure_types.name` 还原到可入账的 Reward 类型；无法一一对应的返回 null。 */
export function mapOriginalTreasureKindName(name: string): Reward['type'] | null {
  return TREASURE_KIND_TO_REWARD[name.trim()] ?? null;
}

/** 按原版中文 `award_kind`（patrol_events）还原 Reward 类型。 */
export function mapPatrolAwardKind(kind: string): Reward['type'] | null {
  return AWARD_KIND_TO_REWARD[kind.trim()] ?? null;
}

export function findTreasureKind(
  kinds: readonly Wp12TreasureKind[],
  treasureType: number,
): Wp12TreasureKind | null {
  return kinds.find((item) => item.id === treasureType) ?? null;
}

/**
 * 将原版 `(treasure_type, amount)` 转换为可入账奖励 + 不可入账记录。
 * 不存在的 type 或当前无对应钱包的原版资源（强化石/铭石/魂等）进入 `unmapped`，不伪造入账。
 */
export function grantOriginalTreasure(
  kinds: readonly Wp12TreasureKind[],
  treasureType: number,
  amount: number,
): Wp12RewardBundle {
  const safeAmount = Math.max(0, Math.floor(amount));
  const kind = findTreasureKind(kinds, treasureType);
  const name = kind?.name ?? `treasure_${treasureType}`;
  const rewardType = kind ? mapOriginalTreasureKindName(kind.name) : null;
  if (safeAmount <= 0) return { rewards: [], unmapped: [] };
  if (rewardType) return { rewards: [{ type: rewardType, amount: safeAmount }], unmapped: [] };
  return { rewards: [], unmapped: [{ treasureType, name, amount: safeAmount }] };
}

/** 合并多组奖励包（同类 Reward 累加；unmapped 按 type+name 合并）。 */
export function mergeRewardBundles(bundles: readonly Wp12RewardBundle[]): Wp12RewardBundle {
  const rewards = new Map<string, Reward>();
  const unmapped = new Map<string, Wp12UnmappedReward>();
  for (const bundle of bundles) {
    for (const reward of bundle.rewards) {
      const key = reward.type === 'ITEM' ? `ITEM:${reward.itemId ?? ''}` : reward.type;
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

/** building_products 单次产出：只把有真实钱包的产出映射为 Reward，其余落入 unmapped。 */
export function calcProduceOutcome(product: Wp12BuildingProduct): Wp12ProductOutcome {
  const rewards: Reward[] = [];
  const unmapped: Wp12UnmappedReward[] = [];
  if ((product.moneyOutput ?? 0) > 0) rewards.push({ type: 'COPPER', amount: product.moneyOutput ?? 0 });
  if ((product.manaOutput ?? 0) > 0) rewards.push({ type: 'SPIRIT', amount: product.manaOutput ?? 0 });
  if ((product.enchantOutput ?? 0) > 0) {
    unmapped.push({ treasureType: 10, name: 'enchant_stone', amount: product.enchantOutput ?? 0 });
  }
  if ((product.spiritOutput ?? 0) > 0) {
    unmapped.push({ treasureType: 9, name: 'spirit_food', amount: product.spiritOutput ?? 0 });
  }
  if ((product.stoneOutput ?? 0) > 0) {
    unmapped.push({ treasureType: 30, name: 'stone', amount: product.stoneOutput ?? 0 });
  }
  return {
    rewards,
    unmapped,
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
  if (events.length === 0) return null;
  const index = pickWeightedIndex(
    events.map((item) => Math.max(1, item.weight ?? 1)),
    roll,
  );
  return events[index] ?? null;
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
  const rewardType = mapPatrolAwardKind(awardKind);
  const bundle: Wp12RewardBundle =
    rewardType && amount > 0
      ? { rewards: [{ type: rewardType, amount }], unmapped: [] }
      : amount > 0
        ? { rewards: [], unmapped: [{ treasureType: 0, name: awardKind, amount }] }
        : { rewards: [], unmapped: [] };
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
  return { rewards: [], unmapped: [{ treasureType: 10, name: 'enchant_stone', amount: value }] };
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

