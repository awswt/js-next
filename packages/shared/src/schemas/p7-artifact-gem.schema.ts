/**
 * Phase 7 WT-2 共享契约：神器/法宝 + 宝石与套装 + 符文系统。
 *
 * 架构约束：
 * - 纯 TypeScript + Zod（零平台 I/O，不引入 fs / node:crypto / window）。
 * - 聚合计算器 `computeArtifactGemRuneBonuses` 为纯函数，供服务端权威结算、
 *   合并后挂入 `player-modifiers.ts` 以及前端面板实时预览复用。
 */
import { z } from 'zod';
import { QUALITIES, type Quality } from '../types/enums.js';
import { STAT_KEYS, type StatKey } from './tables.schema.js';
import { MAX_DAMAGE_REDUCTION, StatBonusSchema, type PercentageModifiers, type StatBonus } from '../formulas/stats.js';
import { PlayerStateResponseSchema, RewardListSchema } from './api.schema.js';

const IdSchema = z.string().min(1).max(128);
const NonNegInt = z.number().int().min(0);
const PosInt = z.number().int().positive();
const QualitySchema = z.enum(QUALITIES);

/* -------------------------------------------------------------------------- */
/* 1. 配置表 Schema（对应 data/tables/seed/p7-artifact-gem-rune.json）          */
/* -------------------------------------------------------------------------- */

export const P7CostSchema = z.object({
  copper: NonNegInt,
  spirit: NonNegInt,
});
export type P7Cost = z.infer<typeof P7CostSchema>;

export const P7ArtifactAttribParamSchema = z.object({
  level: PosInt,
  attribKey: z.string().min(1),
  rawParam: z.number().int(),
  bonuses: z.array(StatBonusSchema),
  dmgBonus: z.number().min(0).default(0),
  dmgReduction: z.number().min(0).default(0),
  specialTag: z.string().min(1).optional(),
});
export type P7ArtifactAttribParam = z.infer<typeof P7ArtifactAttribParamSchema>;

export const P7ArtifactForgeTierSchema = z.object({
  forgeLevel: z.number().int().min(0).max(1),
  name: z.string().min(1).max(48),
  description: z.string().min(1).max(240),
  icon: NonNegInt,
  quality: QualitySchema,
  maxLevel: PosInt,
  attribParams: z.array(P7ArtifactAttribParamSchema),
});
export type P7ArtifactForgeTier = z.infer<typeof P7ArtifactForgeTierSchema>;

export const P7ArtifactTemplateSchema = z.object({
  id: IdSchema,
  templateId: PosInt,
  name: z.string().min(1).max(48),
  description: z.string().min(1).max(240),
  icon: NonNegInt,
  quality: QualitySchema,
  canForge: z.boolean(),
  maxLevel: PosInt,
  forgeMaxLevel: PosInt.optional(),
  forgeRequiredLevel: PosInt,
  unlockCost: P7CostSchema,
  forgeAscendCost: P7CostSchema,
  baseTier: P7ArtifactForgeTierSchema,
  forgedTier: P7ArtifactForgeTierSchema.optional(),
});
export type P7ArtifactTemplate = z.infer<typeof P7ArtifactTemplateSchema>;

export const P7ArtifactUpgradeCostSchema = z.object({
  level: PosInt,
  copper: NonNegInt,
  spirit: NonNegInt,
  stones: NonNegInt,
});
export type P7ArtifactUpgradeCost = z.infer<typeof P7ArtifactUpgradeCostSchema>;

export const P7ArtifactSectionSchema = z.object({
  templates: z.array(P7ArtifactTemplateSchema).min(1),
  upgradeCosts: z.array(P7ArtifactUpgradeCostSchema).min(1),
  advancedUpgradeCosts: z.array(P7ArtifactUpgradeCostSchema).min(1),
  rawAttribParamCount: PosInt,
});
export type P7ArtifactSection = z.infer<typeof P7ArtifactSectionSchema>;

export const P7GemPropertyEntrySchema = z.object({
  id: PosInt,
  name: z.string().min(1),
  quality: QualitySchema,
  colorId: z.number().int().min(0).max(3),
  propertyName: z.string().min(1),
  propertyValue: z.number(),
  bonuses: z.array(StatBonusSchema),
  dmgBonus: z.number().min(0).default(0),
  dmgReduction: z.number().min(0).default(0),
});
export type P7GemPropertyEntry = z.infer<typeof P7GemPropertyEntrySchema>;

export const P7GemTemplateSchema = z.object({
  id: IdSchema,
  templateId: PosInt,
  name: z.string().min(1).max(64),
  quality: QualitySchema,
  qualityNum: z.number().int().min(2).max(5),
  colorId: z.number().int().min(0).max(3),
  colorName: z.string().min(1),
  socketMask: z.number().int().min(1).max(255),
  propertyIds: z.array(PosInt).min(1),
  fullPropertyName: z.string().optional(),
  bonuses: z.array(StatBonusSchema),
  fullBonuses: z.array(StatBonusSchema),
  craftCost: P7CostSchema,
});
export type P7GemTemplate = z.infer<typeof P7GemTemplateSchema>;

export const P7GemSocketSchema = z.object({
  socket: z.number().int().min(0).max(7),
  name: z.string().min(1),
});
export type P7GemSocket = z.infer<typeof P7GemSocketSchema>;

export const P7GemGrowRuleSchema = z.object({
  quality: QualitySchema,
  qualityNum: z.number().int().min(2).max(5),
  maxLevel: z.number().int().min(1).max(10),
  growthPerLevelPct: z.number().min(0),
  upgradeCopperBase: NonNegInt,
  upgradeSpiritBase: NonNegInt,
  promoteCount: z.number().int().min(2),
  promoteCopper: NonNegInt,
});
export type P7GemGrowRule = z.infer<typeof P7GemGrowRuleSchema>;

export const P7GemSuitSchema = z.object({
  id: IdSchema,
  suitId: PosInt,
  name: z.string().min(1).max(64),
  qualityNum: z.number().int().min(0).max(5),
  minGemQuality: QualitySchema.optional(),
  rank: z.number().int().min(1).max(5),
  propertyName: z.string().min(1),
  propertyValue: z.number(),
  blueCount: NonNegInt,
  yellowCount: NonNegInt,
  redCount: NonNegInt,
  mainColor: PosInt,
  subColor: PosInt,
  socketLimit: z.number().int().optional(),
  bonuses: z.array(StatBonusSchema),
  dmgBonus: z.number().min(0).default(0),
  dmgReduction: z.number().min(0).default(0),
});
export type P7GemSuit = z.infer<typeof P7GemSuitSchema>;

export const P7GemSectionSchema = z.object({
  colors: z.record(z.string(), z.string()),
  sockets: z.array(P7GemSocketSchema).length(8),
  propertys: z.array(P7GemPropertyEntrySchema).min(1),
  templates: z.array(P7GemTemplateSchema).min(1),
  grows: z.array(P7GemGrowRuleSchema).min(1),
  suits: z.array(P7GemSuitSchema).min(1),
});
export type P7GemSection = z.infer<typeof P7GemSectionSchema>;

export const P7RuneTypeSchema = z.object({
  runeType: z.number().int().min(1).max(9),
  name: z.string().min(1),
  specId: PosInt,
  specName: z.string().min(1),
});
export type P7RuneType = z.infer<typeof P7RuneTypeSchema>;

export const P7RuneTemplateSchema = z.object({
  id: IdSchema,
  templateId: PosInt,
  runeType: z.number().int().min(1).max(9),
  name: z.string().min(1).max(48),
  rank: z.number().int().min(1).max(10),
  quality: QualitySchema,
  specId: PosInt,
  rawNum: PosInt,
  bonuses: z.array(StatBonusSchema),
  dmgBonus: z.number().min(0).default(0),
  dmgReduction: z.number().min(0).default(0),
  craftCost: P7CostSchema,
  synthCost: P7CostSchema,
});
export type P7RuneTemplate = z.infer<typeof P7RuneTemplateSchema>;

export const P7RuneSetSchema = z.object({
  id: IdSchema,
  setId: PosInt,
  requiredCount: z.number().int().min(1).max(8),
  minRank: z.number().int().min(1).max(10),
  dmgBonus: z.number().min(0),
  dmgReduction: z.number().min(0),
});
export type P7RuneSet = z.infer<typeof P7RuneSetSchema>;

export const P7RuneScoreSchema = z.object({
  rank: z.number().int().min(1).max(10),
  score: PosInt,
  requiredLevel: PosInt,
});
export type P7RuneScore = z.infer<typeof P7RuneScoreSchema>;

export const P7RuneSectionSchema = z.object({
  synthCount: z.number().int().min(2),
  maxSlots: z.number().int().min(1).max(8),
  types: z.array(P7RuneTypeSchema).min(1),
  templates: z.array(P7RuneTemplateSchema).min(1),
  sets: z.array(P7RuneSetSchema).min(1),
  scores: z.array(P7RuneScoreSchema).min(1),
});
export type P7RuneSection = z.infer<typeof P7RuneSectionSchema>;

export const P7TablesDataSchema = z.object({
  version: PosInt,
  sourceSummary: z.record(z.string(), NonNegInt),
  artifacts: P7ArtifactSectionSchema,
  gems: P7GemSectionSchema,
  runes: P7RuneSectionSchema,
});
export type P7TablesData = z.infer<typeof P7TablesDataSchema>;

/* -------------------------------------------------------------------------- */
/* 2. 玩家实例与计算结果 Schema                                                */
/* -------------------------------------------------------------------------- */

export const P7ArtifactInstanceSchema = z.object({
  id: IdSchema,
  templateId: IdSchema,
  level: PosInt,
  forgeTier: z.number().int().min(0).max(1),
  equippedHeroId: IdSchema.nullable(),
});
export type P7ArtifactInstance = z.infer<typeof P7ArtifactInstanceSchema>;

export const P7GemInstanceSchema = z.object({
  id: IdSchema,
  templateId: IdSchema,
  level: z.number().int().min(1).max(10),
  equippedHeroId: IdSchema.nullable(),
  socketIndex: z.number().int().min(0).max(7).nullable(),
});
export type P7GemInstance = z.infer<typeof P7GemInstanceSchema>;

export const P7RuneInstanceSchema = z.object({
  id: IdSchema,
  templateId: IdSchema,
  runeType: z.number().int().min(1).max(9),
  rank: z.number().int().min(1).max(10),
  equippedHeroId: IdSchema.nullable(),
  slotIndex: z.number().int().min(0).max(7).nullable(),
});
export type P7RuneInstance = z.infer<typeof P7RuneInstanceSchema>;

export const P7HeroActiveSuitSchema = z.object({
  heroId: IdSchema,
  activeSuitId: IdSchema,
});
export type P7HeroActiveSuit = z.infer<typeof P7HeroActiveSuitSchema>;

export const P7PercentageBonusesSchema = z.object({
  hpPct: z.number().min(0),
  atkPct: z.number().min(0),
  defPct: z.number().min(0),
  speedPct: z.number().min(0),
  critRateBonus: z.number().min(0),
  critDamageBonus: z.number().min(0),
  blockRateBonus: z.number().min(0),
  dodgeRateBonus: z.number().min(0),
  dmgBonus: z.number().min(0),
  dmgReduction: z.number().min(0).max(MAX_DAMAGE_REDUCTION),
  initRage: z.number().min(0),
});
export type P7PercentageBonuses = z.infer<typeof P7PercentageBonusesSchema>;

export const P7ActiveGemSuitInfoSchema = z.object({
  id: IdSchema,
  name: z.string().min(1),
  rank: z.number().int().min(1).max(5),
  qualityNum: z.number().int().min(0).max(5),
  satisfied: z.boolean(),
  bonuses: z.array(StatBonusSchema),
  dmgBonus: z.number().min(0),
  dmgReduction: z.number().min(0),
});
export type P7ActiveGemSuitInfo = z.infer<typeof P7ActiveGemSuitInfoSchema>;

export const P7ComputedBonusSummarySchema = z.object({
  flatBonuses: z.array(StatBonusSchema),
  percentageBonuses: P7PercentageBonusesSchema,
  activeGemSuit: P7ActiveGemSuitInfoSchema.nullable(),
  activeRuneSet: P7RuneSetSchema.nullable(),
  specialTags: z.array(z.string()),
  powerDelta: NonNegInt,
});
export type P7ComputedBonusSummary = z.infer<typeof P7ComputedBonusSummarySchema>;

export const P7HeroBonusEntrySchema = z.object({
  heroId: IdSchema,
  summary: P7ComputedBonusSummarySchema,
});
export type P7HeroBonusEntry = z.infer<typeof P7HeroBonusEntrySchema>;

export const P7PlayerStateSchema = z.object({
  artifacts: z.array(P7ArtifactInstanceSchema),
  gems: z.array(P7GemInstanceSchema),
  runes: z.array(P7RuneInstanceSchema),
  heroActiveSuits: z.array(P7HeroActiveSuitSchema),
  heroBonuses: z.array(P7HeroBonusEntrySchema),
});
export type P7PlayerState = z.infer<typeof P7PlayerStateSchema>;

/* -------------------------------------------------------------------------- */
/* 3. REST 请求 / 响应契约                                                     */
/* -------------------------------------------------------------------------- */

export const P7CatalogResponseSchema = P7TablesDataSchema;
export type P7CatalogResponse = z.infer<typeof P7CatalogResponseSchema>;

export const P7StateResponseSchema = z.object({
  state: P7PlayerStateSchema,
});
export type P7StateResponse = z.infer<typeof P7StateResponseSchema>;

export const P7ForgeArtifactRequestSchema = z
  .object({
    templateId: IdSchema,
  })
  .strict();
export type P7ForgeArtifactRequest = z.infer<typeof P7ForgeArtifactRequestSchema>;

export const P7UpgradeArtifactRequestSchema = z
  .object({
    artifactId: IdSchema,
    mode: z.enum(['LEVEL', 'ASCEND']).default('LEVEL'),
  })
  .strict();
export type P7UpgradeArtifactRequest = z.infer<typeof P7UpgradeArtifactRequestSchema>;

export const P7EquipArtifactRequestSchema = z
  .object({
    heroId: IdSchema,
    artifactId: IdSchema.nullable(),
  })
  .strict();
export type P7EquipArtifactRequest = z.infer<typeof P7EquipArtifactRequestSchema>;

export const P7CraftGemRequestSchema = z
  .object({
    templateId: IdSchema,
  })
  .strict();
export type P7CraftGemRequest = z.infer<typeof P7CraftGemRequestSchema>;

export const P7SocketGemRequestSchema = z
  .object({
    heroId: IdSchema,
    socketIndex: z.number().int().min(0).max(7),
    gemId: IdSchema.nullable(),
  })
  .strict();
export type P7SocketGemRequest = z.infer<typeof P7SocketGemRequestSchema>;

export const P7SynthesizeGemRequestSchema = z
  .object({
    mode: z.enum(['UPGRADE', 'PROMOTE']),
    primaryGemId: IdSchema,
    materialGemIds: z.array(IdSchema).max(10),
    targetTemplateId: IdSchema.optional(),
  })
  .strict();
export type P7SynthesizeGemRequest = z.infer<typeof P7SynthesizeGemRequestSchema>;

export const P7ActivateGemSuitRequestSchema = z
  .object({
    heroId: IdSchema,
    suitId: IdSchema.nullable(),
  })
  .strict();
export type P7ActivateGemSuitRequest = z.infer<typeof P7ActivateGemSuitRequestSchema>;

export const P7CraftRuneRequestSchema = z
  .object({
    runeType: z.number().int().min(1).max(9),
  })
  .strict();
export type P7CraftRuneRequest = z.infer<typeof P7CraftRuneRequestSchema>;

export const P7SynthesizeRuneRequestSchema = z
  .object({
    primaryRuneId: IdSchema,
    materialRuneIds: z.array(IdSchema).min(1).max(8),
  })
  .strict();
export type P7SynthesizeRuneRequest = z.infer<typeof P7SynthesizeRuneRequestSchema>;

export const P7EquipRuneRequestSchema = z
  .object({
    heroId: IdSchema,
    slotIndex: z.number().int().min(0).max(7),
    runeId: IdSchema.nullable(),
  })
  .strict();
export type P7EquipRuneRequest = z.infer<typeof P7EquipRuneRequestSchema>;

export const P7MutationResponseSchema = z.object({
  state: P7PlayerStateSchema,
  playerState: PlayerStateResponseSchema,
  cost: RewardListSchema,
  message: z.string().min(1),
});
export type P7MutationResponse = z.infer<typeof P7MutationResponseSchema>;

/* -------------------------------------------------------------------------- */
/* 4. 纯函数索引、条件校验与战力/属性聚合计算器                                */
/* -------------------------------------------------------------------------- */

const QUALITY_ORDER = new Map<Quality, number>(QUALITIES.map((q, idx) => [q, idx + 1]));

export function compareP7Quality(a: Quality, b: Quality): number {
  return (QUALITY_ORDER.get(a) ?? 0) - (QUALITY_ORDER.get(b) ?? 0);
}

export interface P7TableLookup {
  readonly data: P7TablesData;
  readonly artifactsById: ReadonlyMap<string, P7ArtifactTemplate>;
  readonly gemsById: ReadonlyMap<string, P7GemTemplate>;
  readonly gemGrowsByQuality: ReadonlyMap<Quality, P7GemGrowRule>;
  readonly gemSuitsById: ReadonlyMap<string, P7GemSuit>;
  readonly runesById: ReadonlyMap<string, P7RuneTemplate>;
  readonly runesByTypeRank: ReadonlyMap<string, P7RuneTemplate>;
  readonly runeTypesById: ReadonlyMap<number, P7RuneType>;
}

const lookupCache = new WeakMap<P7TablesData, P7TableLookup>();

export function createP7TableLookup(data: P7TablesData): P7TableLookup {
  const cached = lookupCache.get(data);
  if (cached) return cached;

  const artifactsById = new Map(data.artifacts.templates.map((t) => [t.id, t]));
  const gemsById = new Map(data.gems.templates.map((t) => [t.id, t]));
  const gemGrowsByQuality = new Map(data.gems.grows.map((g) => [g.quality, g]));
  const gemSuitsById = new Map(data.gems.suits.map((s) => [s.id, s]));
  const runesById = new Map(data.runes.templates.map((r) => [r.id, r]));
  const runesByTypeRank = new Map(data.runes.templates.map((r) => [`${r.runeType}:${r.rank}`, r]));
  const runeTypesById = new Map(data.runes.types.map((t) => [t.runeType, t]));

  const built: P7TableLookup = {
    data,
    artifactsById,
    gemsById,
    gemGrowsByQuality,
    gemSuitsById,
    runesById,
    runesByTypeRank,
    runeTypesById,
  };
  lookupCache.set(data, built);
  return built;
}

/** 单颗镶嵌宝石提供的套装颜色点数（Lv.1-2=1点，每升2级+1点，最高5点）。 */
export function gemSuitColorPoints(level: number): number {
  const safeLevel = Number.isFinite(level) ? Math.max(1, Math.floor(level)) : 1;
  return Math.min(5, Math.ceil(safeLevel / 2));
}

export interface SocketedGemForSuit {
  template: P7GemTemplate;
  level: number;
}

/** 校验当前武将已镶嵌宝石是否满足指定宝石套装的颜色点数与最低品质条件。 */
export function doesHeroSatisfyGemSuit(
  socketedGems: readonly SocketedGemForSuit[],
  suit: P7GemSuit,
): boolean {
  let blue = 0;
  let yellow = 0;
  let red = 0;
  let prismatic = 0;

  for (const gem of socketedGems) {
    if (suit.minGemQuality && compareP7Quality(gem.template.quality, suit.minGemQuality) < 0) {
      continue;
    }
    const pts = gemSuitColorPoints(gem.level);
    if (gem.template.colorId === 0) blue += pts;
    else if (gem.template.colorId === 1) yellow += pts;
    else if (gem.template.colorId === 2) red += pts;
    else prismatic += pts;
  }

  const deficit =
    Math.max(0, suit.blueCount - blue) +
    Math.max(0, suit.yellowCount - yellow) +
    Math.max(0, suit.redCount - red);
  return prismatic >= deficit;
}

/** 从已装配符文中匹配最高可激活的符文共鸣套装。 */
export function resolveActiveRuneSet(
  equippedRunes: readonly P7RuneInstance[],
  runeSets: readonly P7RuneSet[],
): P7RuneSet | null {
  let best: P7RuneSet | null = null;
  for (const setDef of runeSets) {
    const qualifiedCount = equippedRunes.filter((r) => r.rank >= setDef.minRank).length;
    if (qualifiedCount >= setDef.requiredCount) {
      if (!best || setDef.requiredCount > best.requiredCount || setDef.minRank > best.minRank) {
        best = setDef;
      }
    }
  }
  return best;
}

export interface ComputeArtifactGemRuneBonusesInput {
  tables: P7TablesData;
  artifact?: P7ArtifactInstance | null;
  gems?: readonly P7GemInstance[];
  activeSuitId?: string | null;
  runes?: readonly P7RuneInstance[];
}

function roundStatValue(stat: StatKey, value: number): number {
  if (stat === 'HP' || stat === 'ATK' || stat === 'DEF' || stat === 'SPEED') {
    return Math.round(value * 10) / 10;
  }
  return Math.round(value * 10000) / 10000;
}

export interface P7ArtifactAttribSummary {
  flatBonuses: StatBonus[];
  dmgBonus: number;
  dmgReduction: number;
  specialTags: string[];
}

/** 计算单件神器在指定阶位与等级已解锁的累计词条，供权威结算与图鉴预览共用。 */
export function computeArtifactAttribSummary(
  template: P7ArtifactTemplate,
  tier: P7ArtifactForgeTier,
  level: number,
): P7ArtifactAttribSummary {
  const flat = new Map<StatKey, number>();
  let dmgBonus = 0;
  let dmgReduction = 0;
  const specialTags: string[] = [];
  const tagSet = new Set<string>();

  const addParam = (param: P7ArtifactForgeTier['attribParams'][number]) => {
    for (const bonus of param.bonuses) {
      if (Number.isFinite(bonus.value) && bonus.value !== 0) {
        flat.set(bonus.stat, (flat.get(bonus.stat) ?? 0) + bonus.value);
      }
    }
    dmgBonus += param.dmgBonus;
    dmgReduction += param.dmgReduction;
    if (param.specialTag && !tagSet.has(param.specialTag)) {
      tagSet.add(param.specialTag);
      specialTags.push(param.specialTag);
    }
  };

  if (tier.forgeLevel === 1) {
    for (const param of template.baseTier.attribParams) {
      addParam(param);
    }
  }

  const effectiveLevel = Math.min(tier.maxLevel, Math.max(1, Math.floor(level)));
  for (const param of tier.attribParams) {
    if (param.level <= effectiveLevel) {
      addParam(param);
    }
  }

  return {
    flatBonuses: STAT_KEYS.map((stat) => ({
      stat,
      value: flat.get(stat) ?? 0,
    })).filter((bonus) => bonus.value > 0),
    dmgBonus,
    dmgReduction,
    specialTags,
  };
}

/**
 * 纯函数聚合计算单个武将从 神器 + 宝石(含套装) + 符文(含共鸣) 获得的全部属性加成。
 * 可直接在服务端 `player-modifiers.ts::computeHeroStatsForRow` 合并后接入。
 */
export function computeArtifactGemRuneBonuses(
  input: ComputeArtifactGemRuneBonusesInput,
): P7ComputedBonusSummary {
  const lookup = createP7TableLookup(input.tables);
  const flatMap: Record<StatKey, number> = {
    HP: 0,
    ATK: 0,
    DEF: 0,
    SPEED: 0,
    CRIT_RATE: 0,
    CRIT_DAMAGE: 0,
    DODGE_RATE: 0,
    BLOCK_RATE: 0,
  };
  let dmgBonus = 0;
  let dmgReduction = 0;
  const specialTags: string[] = [];
  const tagSet = new Set<string>();

  const addFlat = (bonuses: readonly StatBonus[], factor = 1) => {
    for (const b of bonuses) {
      if (Number.isFinite(b.value) && b.value !== 0) {
        flatMap[b.stat] += b.value * factor;
      }
    }
  };

  // 1) 神器/法宝加成：累加当前阶位下 <= level 的所有 attribParams
  if (input.artifact) {
    const tmpl = lookup.artifactsById.get(input.artifact.templateId);
    if (tmpl) {
      const tier =
        input.artifact.forgeTier >= 1 && tmpl.forgedTier ? tmpl.forgedTier : tmpl.baseTier;
      const summary = computeArtifactAttribSummary(tmpl, tier, input.artifact.level);
      addFlat(summary.flatBonuses);
      dmgBonus += summary.dmgBonus;
      dmgReduction += summary.dmgReduction;
      for (const tag of summary.specialTags) {
        if (!tagSet.has(tag)) {
          tagSet.add(tag);
          specialTags.push(tag);
        }
      }
    }
  }

  // 2) 宝石镶嵌加成 + 套装共鸣
  const socketedForSuit: SocketedGemForSuit[] = [];
  for (const gem of input.gems ?? []) {
    const tmpl = lookup.gemsById.get(gem.templateId);
    if (!tmpl) continue;
    const growRule = lookup.gemGrowsByQuality.get(tmpl.quality);
    const maxLv = growRule?.maxLevel ?? 10;
    const lv = Math.min(maxLv, Math.max(1, Math.floor(gem.level)));
    const growthPct = growRule?.growthPerLevelPct ?? 25;
    const factor = 1 + (lv - 1) * (growthPct / 100);
    addFlat(tmpl.bonuses, factor);
    if (lv >= maxLv) {
      addFlat(tmpl.fullBonuses, 1);
    }
    socketedForSuit.push({ template: tmpl, level: lv });
  }

  let activeGemSuit: P7ActiveGemSuitInfo | null = null;
  if (input.activeSuitId) {
    const suit = lookup.gemSuitsById.get(input.activeSuitId);
    if (suit) {
      const satisfied = doesHeroSatisfyGemSuit(socketedForSuit, suit);
      activeGemSuit = {
        id: suit.id,
        name: suit.name,
        rank: suit.rank,
        qualityNum: suit.qualityNum,
        satisfied,
        bonuses: suit.bonuses,
        dmgBonus: suit.dmgBonus,
        dmgReduction: suit.dmgReduction,
      };
      if (satisfied) {
        addFlat(suit.bonuses);
        dmgBonus += suit.dmgBonus;
        dmgReduction += suit.dmgReduction;
      }
    }
  }

  // 3) 符文装配加成 + 符文共鸣套装
  const validRunes: P7RuneInstance[] = [];
  for (const rune of input.runes ?? []) {
    const tmpl = lookup.runesById.get(rune.templateId);
    if (!tmpl) continue;
    validRunes.push(rune);
    addFlat(tmpl.bonuses);
    dmgBonus += tmpl.dmgBonus;
    dmgReduction += tmpl.dmgReduction;
  }

  const activeRuneSet = resolveActiveRuneSet(validRunes, input.tables.runes.sets);
  if (activeRuneSet) {
    dmgBonus += activeRuneSet.dmgBonus;
    dmgReduction += activeRuneSet.dmgReduction;
  }

  const flatBonuses: StatBonus[] = [];
  for (const key of STAT_KEYS) {
    const val = roundStatValue(key, flatMap[key]);
    if (val > 0) flatBonuses.push({ stat: key, value: val });
  }

  const safeDmgBonus = Math.max(0, Math.round(dmgBonus * 10000) / 10000);
  const safeDmgReduction = Math.min(
    MAX_DAMAGE_REDUCTION,
    Math.max(0, Math.round(dmgReduction * 10000) / 10000),
  );

  const percentageBonuses: P7PercentageBonuses = {
    hpPct: 0,
    atkPct: 0,
    defPct: 0,
    speedPct: 0,
    critRateBonus: 0,
    critDamageBonus: 0,
    blockRateBonus: 0,
    dodgeRateBonus: 0,
    dmgBonus: safeDmgBonus,
    dmgReduction: safeDmgReduction,
    initRage: 0,
  };

  // 与 computeHeroCombatPower 同源权重计算增量战力评分
  const powerDelta = Math.max(
    0,
    Math.round(
      flatMap.HP * 0.15 +
        flatMap.ATK * 4 +
        flatMap.DEF * 2 +
        flatMap.SPEED * 1.5 +
        flatMap.CRIT_RATE * 150 +
        flatMap.CRIT_DAMAGE * 50 +
        (flatMap.DODGE_RATE + flatMap.BLOCK_RATE) * 100 +
        (safeDmgBonus + safeDmgReduction) * 200,
    ),
  );

  return {
    flatBonuses,
    percentageBonuses,
    activeGemSuit,
    activeRuneSet,
    specialTags,
    powerDelta,
  };
}

/** 将 P7 百分比修正安全合并到既有 `PercentageModifiers`（供合并后 player-modifiers.ts 接入）。 */
export function mergeP7PercentageModifiers(
  base: PercentageModifiers,
  p7: P7PercentageBonuses,
): PercentageModifiers {
  return {
    ...base,
    hpPct: (base.hpPct ?? 0) + p7.hpPct,
    atkPct: (base.atkPct ?? 0) + p7.atkPct,
    defPct: (base.defPct ?? 0) + p7.defPct,
    speedPct: (base.speedPct ?? 0) + p7.speedPct,
    critRateBonus: (base.critRateBonus ?? 0) + p7.critRateBonus,
    critDamageBonus: (base.critDamageBonus ?? 0) + p7.critDamageBonus,
    blockRateBonus: (base.blockRateBonus ?? 0) + p7.blockRateBonus,
    dodgeRateBonus: (base.dodgeRateBonus ?? 0) + p7.dodgeRateBonus,
    dmgBonus: (base.dmgBonus ?? 0) + p7.dmgBonus,
    dmgReduction: Math.min(MAX_DAMAGE_REDUCTION, (base.dmgReduction ?? 0) + p7.dmgReduction),
    initRage: (base.initRage ?? 0) + p7.initRage,
  };
}
