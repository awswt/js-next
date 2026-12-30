/**
 * Phase 9.5 WP10 共享契约：装备套装/160 特技/玄铁炼化、护符神铸、法宝熔炼进阶、
 * 宝石符石、1,200 节点科技树。
 *
 * 数据契约来源于 `data/tables/seed/wp10-equipment-tech.json`（由
 * `scripts/extract/build-wp10-equipment-tech.py` 从 `raw_assets/_decoded_tables.pkl` 确定性提取，待 D-05 专项迁移至 device）。
 * 缺失表/缺失字段一律保留在 `meta.missingTables` / `meta.missingFields`，不伪造原始行。
 */
import { z } from 'zod';
import { StatBonusSchema, type PercentageModifiers } from '../formulas/stats.js';
import { PlayerStateResponseSchema } from './api.schema.js';

const IdSchema = z.string().min(1).max(128);
const NonNegInt = z.number().int().min(0);
const PosInt = z.number().int().positive();
const OptNum = z.number().optional();
const OptInt = z.number().int().optional();
const OptStr = z.string().optional();

/** 原始表行里除显式声明字段外还可能存在历史字段：透传但保持类型未知边界。 */
const looseRow = <T extends z.ZodRawShape>(shape: T) => z.object(shape).passthrough();

export const Wp10RawRowSchema = z.record(z.string(), z.unknown());
export type Wp10RawRow = z.infer<typeof Wp10RawRowSchema>;

/* -------------------------------------------------------------------------- */
/* 1. 配置表行 Schema                                                         */
/* -------------------------------------------------------------------------- */

export const Wp10EquipmentSetRowSchema = looseRow({
  id: PosInt,
  idspeciality: OptInt,
  name: OptStr,
  desc: OptStr,
});
export type Wp10EquipmentSetRow = z.infer<typeof Wp10EquipmentSetRowSchema>;

export const Wp10EquipmentSpecialityRowSchema = looseRow({
  id: PosInt,
  idequipment_type: PosInt,
  idspeciality: PosInt,
  ratio: NonNegInt,
});
export type Wp10EquipmentSpecialityRow = z.infer<typeof Wp10EquipmentSpecialityRowSchema>;

export const Wp10EquipmentForgeBonusRowSchema = looseRow({
  id: PosInt,
  rank: PosInt,
  type: PosInt,
  type1: OptInt,
  param1: OptNum,
  type2: OptInt,
  param2: OptNum,
  type3: OptInt,
  param3: OptNum,
  type4: OptInt,
  param4: OptNum,
});
export type Wp10EquipmentForgeBonusRow = z.infer<typeof Wp10EquipmentForgeBonusRowSchema>;

export const Wp10EquipmentForgeChanceRowSchema = looseRow({
  level: PosInt,
  chance1: OptNum,
  chance2: OptNum,
  chance3: OptNum,
  chance4: OptNum,
  chance5: OptNum,
  chance6: OptNum,
  chance7: OptNum,
  chance8: OptNum,
  chance9: OptNum,
  chance10: OptNum,
});
export type Wp10EquipmentForgeChanceRow = z.infer<typeof Wp10EquipmentForgeChanceRowSchema>;

export const Wp10EquipmentForgeCostRowSchema = looseRow({
  rank: PosInt,
  lock0: NonNegInt,
  lock1: NonNegInt,
  lock2: NonNegInt,
});
export type Wp10EquipmentForgeCostRow = z.infer<typeof Wp10EquipmentForgeCostRowSchema>;

export const Wp10EquipmentForgeExpRowSchema = looseRow({
  level: PosInt,
  exp: NonNegInt.optional(),
});
export type Wp10EquipmentForgeExpRow = z.infer<typeof Wp10EquipmentForgeExpRowSchema>;

export const Wp10EquipmentForgeParamRowSchema = looseRow({
  id: PosInt,
  level: PosInt,
  param_type: PosInt,
  param: z.number(),
});
export type Wp10EquipmentForgeParamRow = z.infer<typeof Wp10EquipmentForgeParamRowSchema>;

export const Wp10EquipmentForgePriceRowSchema = looseRow({
  id: OptInt,
  price: NonNegInt,
});
export type Wp10EquipmentForgePriceRow = z.infer<typeof Wp10EquipmentForgePriceRowSchema>;

export const Wp10EquipmentForgeSpecRowSchema = looseRow({
  id: PosInt,
  spec: z.string(),
  desc: OptInt,
});
export type Wp10EquipmentForgeSpecRow = z.infer<typeof Wp10EquipmentForgeSpecRowSchema>;

export const Wp10EquipmentItemRowSchema = looseRow({
  id: PosInt,
  name: OptStr,
  desc: OptStr,
  icon: OptInt,
  idequipment_type: OptInt,
  idequipment_color: OptInt,
  level: OptInt,
  attack: OptNum,
  attack_add: OptNum,
  defence: OptNum,
  defence_add: OptNum,
  spell: OptNum,
  spell_add: OptNum,
  soldier: OptNum,
  soldier_add: OptNum,
  next_id: OptInt,
  next_material: OptInt,
  next_material_count: OptInt,
  require_level: OptInt,
});
export type Wp10EquipmentItemRow = z.infer<typeof Wp10EquipmentItemRowSchema>;

export const Wp10EquipmentEnchantRowSchema = looseRow({
  id: PosInt,
  idequipment_color: PosInt,
  level_min: OptInt,
  level_max: OptInt,
  require_enchant: OptInt,
});
export type Wp10EquipmentEnchantRow = z.infer<typeof Wp10EquipmentEnchantRowSchema>;

export const Wp10EquipmentExpRowSchema = looseRow({
  rank: PosInt,
  exp: NonNegInt,
});
export type Wp10EquipmentExpRow = z.infer<typeof Wp10EquipmentExpRowSchema>;

export const Wp10EquipmentRankNameRowSchema = looseRow({
  rank: PosInt,
  clrname: z.string(),
});
export type Wp10EquipmentRankNameRow = z.infer<typeof Wp10EquipmentRankNameRowSchema>;

export const Wp10EquipmentSlotPriceRowSchema = looseRow({
  id: PosInt,
  slot: PosInt,
  idequipment_type: PosInt,
  money: NonNegInt,
  enchant: OptNum,
  req_level: OptInt,
});
export type Wp10EquipmentSlotPriceRow = z.infer<typeof Wp10EquipmentSlotPriceRowSchema>;

export const Wp10EquipmentTypeRowSchema = looseRow({
  id: OptInt,
  name: OptStr,
  enchantable: z.boolean().optional(),
});
export type Wp10EquipmentTypeRow = z.infer<typeof Wp10EquipmentTypeRowSchema>;

export const Wp10AmuletTemplateRowSchema = looseRow({
  id: PosInt,
  name: OptStr,
  quality: PosInt,
  socket: PosInt,
});
export type Wp10AmuletTemplateRow = z.infer<typeof Wp10AmuletTemplateRowSchema>;

export const Wp10AmuletQualityRowSchema = looseRow({
  id: PosInt,
  name: OptStr,
  value: NonNegInt,
});
export type Wp10AmuletQualityRow = z.infer<typeof Wp10AmuletQualityRowSchema>;

export const Wp10AmuletRankRowSchema = looseRow({
  id: PosInt,
  name: z.string(),
});
export type Wp10AmuletRankRow = z.infer<typeof Wp10AmuletRankRowSchema>;

export const Wp10AmuletSpecialRowSchema = looseRow({
  id: PosInt,
  idamulet_template: PosInt,
  idsuit_effect1: OptInt,
  idsuit_effect2: OptInt,
  idsuit_effect3: OptInt,
  idsuit_effect4: OptInt,
});
export type Wp10AmuletSpecialRow = z.infer<typeof Wp10AmuletSpecialRowSchema>;

export const Wp10AmuletSlotOpenRowSchema = looseRow({
  id: PosInt,
  cost: NonNegInt,
  vip_required: NonNegInt,
});
export type Wp10AmuletSlotOpenRow = z.infer<typeof Wp10AmuletSlotOpenRowSchema>;

export const Wp10ArtifactTemplateRowSchema = looseRow({
  idartifact_template: PosInt,
  isspecial: OptInt,
  origin: OptInt,
  reputation: OptNum,
  money: OptNum,
  canbuy: OptInt,
  max_forge_level: OptInt,
});
export type Wp10ArtifactTemplateRow = z.infer<typeof Wp10ArtifactTemplateRowSchema>;

export const Wp10ArtifactAttributeRowSchema = looseRow({
  id: OptInt,
  name: z.string(),
});
export type Wp10ArtifactAttributeRow = z.infer<typeof Wp10ArtifactAttributeRowSchema>;

export const Wp10ArtifactAttribParamRowSchema = looseRow({
  id: PosInt,
  idartifact_template: PosInt,
  level: PosInt,
  attrib: PosInt,
  param: z.number(),
});
export type Wp10ArtifactAttribParamRow = z.infer<typeof Wp10ArtifactAttribParamRowSchema>;

export const Wp10ArtifactLuckChanceRowSchema = looseRow({
  id: PosInt,
  id_level: PosInt,
  luck: OptInt,
  id_high_stone: OptInt,
  chance: NonNegInt,
});
export type Wp10ArtifactLuckChanceRow = z.infer<typeof Wp10ArtifactLuckChanceRowSchema>;

export const Wp10ArtifactUpgradeRowSchema = looseRow({
  level: PosInt,
  stones: OptInt,
  value: OptInt,
});
export type Wp10ArtifactUpgradeRow = z.infer<typeof Wp10ArtifactUpgradeRowSchema>;

export const Wp10ArtifactUpgradeAdvancedRowSchema = looseRow({
  level: PosInt,
  need_exp: NonNegInt,
});
export type Wp10ArtifactUpgradeAdvancedRow = z.infer<typeof Wp10ArtifactUpgradeAdvancedRowSchema>;

export const Wp10ArtifactExpBandRowSchema = looseRow({
  id_exp_pool: OptInt,
  minexp_normal: OptNum,
  maxexp_normal: OptNum,
  minexp_lucky: OptNum,
  maxexp_lucky: OptNum,
  minexp_very_lucky: OptNum,
  maxexp_very_lucky: OptNum,
});
export type Wp10ArtifactExpBandRow = z.infer<typeof Wp10ArtifactExpBandRowSchema>;

export const Wp10ArtifactForgeInfoRowSchema = looseRow({
  id: PosInt,
  idartifact_template: PosInt,
  name: OptStr,
  icon: OptInt,
  desc: OptStr,
  maxlevel: OptInt,
  color: OptInt,
  forge_level: OptInt,
});
export type Wp10ArtifactForgeInfoRow = z.infer<typeof Wp10ArtifactForgeInfoRowSchema>;

export const Wp10ArtifactForgeGrowupRowSchema = looseRow({
  id: PosInt,
  total_experience: OptNum,
  exp1: OptNum,
  idtreasure2: OptInt,
  requirement2: OptNum,
  exp2: OptNum,
  idtreasure3: OptInt,
  requirement3: OptNum,
  exp3: OptNum,
});
export type Wp10ArtifactForgeGrowupRow = z.infer<typeof Wp10ArtifactForgeGrowupRowSchema>;

export const Wp10ArtifactForgeRequirementRowSchema = looseRow({
  idartifact_template: PosInt,
  required_level: PosInt,
  idtreasure1: OptInt,
  param1: OptNum,
  idtreasure2: OptInt,
  param2: OptNum,
});
export type Wp10ArtifactForgeRequirementRow = z.infer<typeof Wp10ArtifactForgeRequirementRowSchema>;

export const Wp10ArtifactZhihengRowSchema = looseRow({
  idartifact_zhiheng: PosInt,
  gold: NonNegInt,
  time: NonNegInt,
});
export type Wp10ArtifactZhihengRow = z.infer<typeof Wp10ArtifactZhihengRowSchema>;

export const Wp10GemTypeRowSchema = looseRow({
  id: PosInt,
  name: z.string(),
  color: OptInt,
});
export type Wp10GemTypeRow = z.infer<typeof Wp10GemTypeRowSchema>;

export const Wp10GemColorRowSchema = looseRow({
  id: OptInt,
  name: z.string(),
});
export type Wp10GemColorRow = z.infer<typeof Wp10GemColorRowSchema>;

export const Wp10GemTemplateRowSchema = looseRow({
  id: PosInt,
  quality: PosInt,
  color: OptInt,
  idproperty1: OptInt,
  idproperty2: OptInt,
  idproperty3: OptInt,
  idproperty_full: OptInt,
  ratio: OptNum,
  socket_limit: NonNegInt,
});
export type Wp10GemTemplateRow = z.infer<typeof Wp10GemTemplateRowSchema>;

export const Wp10GemPropertyRowSchema = looseRow({
  id: PosInt,
  name: z.string(),
  quality: PosInt,
  property_name: z.string(),
  property_value: z.number(),
  color: OptInt,
});
export type Wp10GemPropertyRow = z.infer<typeof Wp10GemPropertyRowSchema>;

export const Wp10GemSuitRowSchema = looseRow({
  id: PosInt,
  name: z.string(),
  quality: OptInt,
  rank: PosInt,
  property_name: OptStr,
  property_value: OptNum,
  blue_count: OptInt,
  yellow_count: OptInt,
  red_count: OptInt,
  main_color: OptInt,
  sub_color: OptInt,
  socket_limit: OptInt,
  ratio: OptNum,
});
export type Wp10GemSuitRow = z.infer<typeof Wp10GemSuitRowSchema>;

export const Wp10GemSocketRowSchema = looseRow({
  socket: OptInt,
  name: z.string(),
});
export type Wp10GemSocketRow = z.infer<typeof Wp10GemSocketRowSchema>;

export const Wp10GemSlotOpenRowSchema = looseRow({
  id: PosInt,
  cost: NonNegInt,
  vip_required: NonNegInt,
});
export type Wp10GemSlotOpenRow = z.infer<typeof Wp10GemSlotOpenRowSchema>;

export const Wp10GemTrainRowSchema = looseRow({
  id: PosInt,
  type: PosInt,
  grow_value: NonNegInt,
  grow_ratio: OptInt,
});
export type Wp10GemTrainRow = z.infer<typeof Wp10GemTrainRowSchema>;

export const Wp10GemGrowRowSchema = looseRow({
  quality: PosInt,
  shard_count: NonNegInt,
  grow2: OptInt,
  grow3: OptInt,
  grow4: OptInt,
  grow5: OptInt,
  grow6: OptInt,
  grow7: OptInt,
  grow8: OptInt,
  grow9: OptInt,
  grow10: OptInt,
  gold_grow: OptInt,
  gold_grow_exp: OptInt,
  value: OptNum,
  exp_value: OptNum,
  essence_min: OptInt,
  essence_max: OptInt,
});
export type Wp10GemGrowRow = z.infer<typeof Wp10GemGrowRowSchema>;

export const Wp10GemTypeRatioRowSchema = looseRow({
  id: PosInt,
  name: z.string(),
  ratio1: OptNum,
  ratio2: OptNum,
  ratio3: OptNum,
  ratio4: OptNum,
  ratio5: OptNum,
  ratio6: OptNum,
  ratio7: OptNum,
});
export type Wp10GemTypeRatioRow = z.infer<typeof Wp10GemTypeRatioRowSchema>;

export const Wp10RuneTemplateRowSchema = looseRow({
  idrune_template: PosInt,
  rune_type: PosInt,
  num: PosInt,
  rank: PosInt,
  spec: PosInt,
  quality: PosInt,
});
export type Wp10RuneTemplateRow = z.infer<typeof Wp10RuneTemplateRowSchema>;

export const Wp10RuneSetRowSchema = looseRow({
  id: PosInt,
  num: PosInt,
  level: PosInt,
  spec1: OptInt,
  param1: OptNum,
  spec2: OptInt,
  param2: OptNum,
});
export type Wp10RuneSetRow = z.infer<typeof Wp10RuneSetRowSchema>;

export const Wp10RuneScoreRowSchema = looseRow({
  rank: PosInt,
  score: NonNegInt,
  required_level: OptInt,
});
export type Wp10RuneScoreRow = z.infer<typeof Wp10RuneScoreRowSchema>;

export const Wp10RuneNameRowSchema = looseRow({
  type: PosInt,
  name: z.number(),
});
export type Wp10RuneNameRow = z.infer<typeof Wp10RuneNameRowSchema>;

export const Wp10TechNodeTemplateRowSchema = looseRow({
  id: PosInt,
  tech_type: PosInt,
  reqlevel: OptInt,
  max_tech_point: PosInt,
  icon: OptInt,
  id_ui: PosInt,
});
export type Wp10TechNodeTemplateRow = z.infer<typeof Wp10TechNodeTemplateRowSchema>;

export const Wp10TechNodeInfoRowSchema = looseRow({
  id: PosInt,
  idnode: PosInt,
  idtech_point: PosInt,
  type: z.string(),
  param: z.number(),
  cd_time: NonNegInt,
  tooltip: OptInt,
  cost_treasure_type1: OptInt,
  cost_treasure_type2: OptInt,
  cost_treasure_type3: OptInt,
  cost_treasure_type4: OptInt,
  cost_treasure_type5: OptInt,
  cost_treasure_count1: OptNum,
  cost_treasure_count2: OptNum,
  cost_treasure_count3: OptNum,
  cost_treasure_count4: OptNum,
  cost_treasure_count5: OptNum,
  tech_param: OptInt,
});
export type Wp10TechNodeInfoRow = z.infer<typeof Wp10TechNodeInfoRowSchema>;

export const Wp10TechConnectRowSchema = looseRow({
  id: PosInt,
  idtree: PosInt,
  previous: PosInt,
  next: PosInt,
});
export type Wp10TechConnectRow = z.infer<typeof Wp10TechConnectRowSchema>;

export const Wp10TechClassRowSchema = looseRow({
  id: PosInt,
  name: z.string(),
});
export type Wp10TechClassRow = z.infer<typeof Wp10TechClassRowSchema>;

export const Wp10TechConsumeRowSchema = looseRow({
  id: PosInt,
  idtech: PosInt,
  level: PosInt,
  practice: NonNegInt,
  point: NonNegInt,
});
export type Wp10TechConsumeRow = z.infer<typeof Wp10TechConsumeRowSchema>;

export const Wp10TechEffectTypeRowSchema = looseRow({
  id: PosInt,
  effect_name: z.string(),
});
export type Wp10TechEffectTypeRow = z.infer<typeof Wp10TechEffectTypeRowSchema>;

export const Wp10TechRowSchema = looseRow({
  id: PosInt,
  idtech_class: PosInt,
  min_building_lvl: OptInt,
  name: z.string(),
  desc: OptStr,
  require_blvl_interval: OptInt,
  max_level: PosInt.optional(),
  effect_type: OptInt,
  startup_level: OptInt,
  effect_value: OptNum,
  visible_lvl: OptInt,
});
export type Wp10TechRow = z.infer<typeof Wp10TechRowSchema>;

export const Wp10TechQueueBuyCostRowSchema = looseRow({
  idtimes: PosInt,
  gold_cost: NonNegInt,
});
export type Wp10TechQueueBuyCostRow = z.infer<typeof Wp10TechQueueBuyCostRowSchema>;

export const Wp10TechQueueCdClearCostRowSchema = looseRow({
  id: OptInt,
  idtimes: OptInt,
  gold_cost: NonNegInt,
});
export type Wp10TechQueueCdClearCostRow = z.infer<typeof Wp10TechQueueCdClearCostRowSchema>;

export const Wp10TechBookCopySettingRowSchema = looseRow({
  id: PosInt,
  free_copy_times: OptInt,
  free_copy_time: OptInt,
  free_copy_number: OptInt,
  free_copy_crit_chance: OptNum,
  free_copy_crit_ratio: OptNum,
  gold_copy_cost: OptNum,
  gold_copy_number: OptInt,
  gold_copy_crit_chance: OptNum,
  gold_copy_crit_ratio: OptNum,
});
export type Wp10TechBookCopySettingRow = z.infer<typeof Wp10TechBookCopySettingRowSchema>;

/* 采石 enchant_* 表结构较杂，保留原始行（meta 记录实际字段覆盖）。 */
export const Wp10EnchantDigAwardRowSchema = looseRow({
  id: PosInt,
  times: OptInt,
  treasure_type: OptInt,
  param1: OptNum,
  isgold: z.boolean().optional(),
});
export const Wp10EnchantHarvestChanceRowSchema = looseRow({
  id: PosInt,
  name: OptStr,
  num: OptInt,
  sliver_chance: OptInt,
  buffed_sliver_chance: OptInt,
  gold_chance: OptInt,
  buffed_gold_chance: OptInt,
  isdouble: z.boolean().optional(),
});
export const Wp10EnchantHarvestGoldRowSchema = looseRow({
  time: PosInt,
  gold: OptInt,
});
export const Wp10EnchantPriceRowSchema = looseRow({
  level: PosInt,
  weapon: OptInt,
  armor: OptInt,
  enchant: OptNum,
  up: OptInt,
  weapon_value: OptNum,
  armor_value: OptNum,
});
export const Wp10EnchantTimeRowSchema = looseRow({
  idenchant_time: PosInt,
  start_time: OptInt,
  end_time: OptInt,
  prev_time: OptInt,
  desc: OptStr,
});
export type Wp10EnchantTimeRow = z.infer<typeof Wp10EnchantTimeRowSchema>;

/**
 * 原版 vip_template 的采石字段映射：goldenchantharvest_times（每日金镐次数上限）与 buy_silver（终身可购买银镐次数）。
 * 不再自造次数——逐级对应原版 vip_template（level 0..10）。
 */
export const Wp10EnchantVipLimitRowSchema = looseRow({
  level: NonNegInt,
  goldenchantharvest_times: NonNegInt,
  buy_silver: NonNegInt,
});
export type Wp10EnchantVipLimitRow = z.infer<typeof Wp10EnchantVipLimitRowSchema>;

/** 原版银镐购买（EnchantUI.cs `setConsume(5, 38, OnComfirmBuySilver)` → cs_buysilver / sc_buysilver.cost）：花费元宝 gold_cost，consume_tip=38 为原版确认弹窗提示 id。 */
export const Wp10EnchantSilverPurchaseRowSchema = looseRow({
  id: PosInt,
  gold_cost: PosInt,
  consume_tip: PosInt,
});
export type Wp10EnchantSilverPurchaseRow = z.infer<typeof Wp10EnchantSilverPurchaseRowSchema>;

/** 原版角色货币 enchant_stone → 本作背包道具的显式映射（EnchantUI/EquipmentReinforceUI 中的强化石）。 */
export const Wp10EnchantStoneItemRowSchema = looseRow({
  id: PosInt,
  source_currency: z.literal('enchant_stone'),
  material_id: z.string().min(1),
});
export type Wp10EnchantStoneItemRow = z.infer<typeof Wp10EnchantStoneItemRowSchema>;

/* -------------------------------------------------------------------------- */
/* 1b. R3-B 养成闭环扩展表（材料消耗 / 附魔挖矿采灵 / 法宝锻造 / 符石开孔）        */
/* -------------------------------------------------------------------------- */

/** 装备炼化玄铁消耗：按装备品阶（rank）配置材料与数量。 */
export const Wp10ForgeMaterialCostRowSchema = looseRow({
  id: PosInt,
  rank: PosInt,
  material_id: z.string().min(1),
  count: NonNegInt,
});
export type Wp10ForgeMaterialCostRow = z.infer<typeof Wp10ForgeMaterialCostRowSchema>;

/** 护符工具（原版 amulet_forge_tool）消耗：按操作类型配置工具数量与附加铜钱。 */
export const Wp10AmuletForgeToolRowSchema = looseRow({
  id: PosInt,
  op: z.enum(['exchange', 'slot_open', 'forge']),
  material_id: z.string().min(1),
  count: NonNegInt,
  copper: NonNegInt,
});
export type Wp10AmuletForgeToolRow = z.infer<typeof Wp10AmuletForgeToolRowSchema>;

/** 宝石合成配方：按目标品质消耗宝石精华与铜钱。 */
export const Wp10GemSynthesisRecipeRowSchema = looseRow({
  id: PosInt,
  quality: PosInt,
  material_id: z.string().min(1),
  count: NonNegInt,
  copper: NonNegInt,
});
export type Wp10GemSynthesisRecipeRow = z.infer<typeof Wp10GemSynthesisRecipeRowSchema>;

/** 宝石培养材料：按当前宝石等级消耗宝石精华。 */
export const Wp10GemTrainMaterialRowSchema = looseRow({
  id: PosInt,
  level: PosInt,
  material_id: z.string().min(1),
  count: NonNegInt,
});
export type Wp10GemTrainMaterialRow = z.infer<typeof Wp10GemTrainMaterialRowSchema>;

/** 宝石分解产出：按宝石品质产出宝石碎片。 */
export const Wp10GemDisassembleMaterialRowSchema = looseRow({
  id: PosInt,
  quality: PosInt,
  material_id: z.string().min(1),
  count: NonNegInt,
});
export type Wp10GemDisassembleMaterialRow = z.infer<typeof Wp10GemDisassembleMaterialRowSchema>;

/** 符石材料消耗：兑换 / 合成 / 一键升级各自消耗的符石碎片数量。 */
export const Wp10RuneMaterialRowSchema = looseRow({
  id: PosInt,
  op: z.enum(['exchange', 'fuse', 'rapid_up']),
  material_id: z.string().min(1),
  count: NonNegInt,
  copper: NonNegInt,
  spirit: NonNegInt,
});
export type Wp10RuneMaterialRow = z.infer<typeof Wp10RuneMaterialRowSchema>;

/** 符石孔位规则：基础孔位、上限与扩展孔位的材料/铜钱递增。 */
export const Wp10RuneSlotRuleRowSchema = looseRow({
  id: PosInt,
  base_slots: PosInt,
  max_slots: PosInt,
  material_id: z.string().min(1),
  base_count: NonNegInt,
  count_step: NonNegInt,
  base_copper: NonNegInt,
  copper_step: NonNegInt,
});
export type Wp10RuneSlotRuleRow = z.infer<typeof Wp10RuneSlotRuleRowSchema>;

/** 法宝精魄兑换：铜钱 → 法宝精魄数量。 */
export const Wp10ArtifactMaterialExchangeRowSchema = looseRow({
  id: PosInt,
  material_id: z.string().min(1),
  copper: NonNegInt,
  quantity: PosInt,
});
export type Wp10ArtifactMaterialExchangeRow = z.infer<typeof Wp10ArtifactMaterialExchangeRowSchema>;

/** 法宝锻造等级：从 forgeLevel 升到下一级所需精魄/铜钱与该级战力乘区百分比。 */
export const Wp10ArtifactForgeLevelRowSchema = looseRow({
  id: PosInt,
  forgeLevel: NonNegInt,
  material_id: z.string().min(1),
  count: NonNegInt,
  copper: NonNegInt,
  bonus_pct: NonNegInt,
});
export type Wp10ArtifactForgeLevelRow = z.infer<typeof Wp10ArtifactForgeLevelRowSchema>;

/* -------------------------------------------------------------------------- */
/* 2. Seed 上下文                                                             */
/* -------------------------------------------------------------------------- */

export const Wp10SeedMetaSchema = z.object({
  generatedBy: z.string(),
  source: z.string(),
  tableCounts: z.record(z.string(), NonNegInt),
  rawTableCounts: z.record(z.string(), NonNegInt),
  skippedEmptyRows: z.record(z.string(), NonNegInt),
  missingTables: z.array(z.string()),
  missingFields: z.record(z.string(), z.array(z.string())),
  partialFields: z.record(z.string(), z.record(z.string(), NonNegInt)).optional(),
  fieldCoverage: z.record(z.string(), z.record(z.string(), NonNegInt)),
  anomalies: z.array(z.record(z.string(), z.unknown())),
});
export type Wp10SeedMeta = z.infer<typeof Wp10SeedMetaSchema>;

/**
 * 12 法宝降级规则（原版 ArtifactDowngradeUI.cs）：
 * 降级后等级重置回 1；免费返还累计升级消耗的 `freeReturnRate`（原版 90%），
 * 消耗 `goldCost` 元宝（原版 10）则按 `paidReturnRate`（原版 100%）全额返还。
 */
export const Wp10ArtifactDowngradeConfigSchema = z.object({
  freeReturnRate: z.number().min(0).max(1),
  paidReturnRate: z.number().min(0).max(1),
  goldCost: NonNegInt,
});
export type Wp10ArtifactDowngradeConfig = z.infer<typeof Wp10ArtifactDowngradeConfigSchema>;

/**
 * 09 煌彩（橙）宝石摘除规则（原版 AmuletUI.cs `canOrangeGemDisassembly` / `cs_remove_orange_gem`）：
 * 持有煌彩宝石数量 ≥ `minOwnedCount`（原版 count > 8）且目标宝石未镶嵌时可摘除；
 * 免费返还 `成长值 × freeShardRate` 宝石碎片（原版 ×5），
 * 消耗 `goldCost` 元宝（原版 10）返还 `成长值 × paidShardRate` 宝石碎片（原版 ×6.5）。
 */
export const Wp10OrangeGemRemoveConfigSchema = z.object({
  freeShardRate: z.number().nonnegative(),
  paidShardRate: z.number().nonnegative(),
  goldCost: NonNegInt,
  minOwnedCount: PosInt,
});
export type Wp10OrangeGemRemoveConfig = z.infer<typeof Wp10OrangeGemRemoveConfigSchema>;

export const Wp10TablesSchema = z.object({
  equipment_sets: z.array(Wp10EquipmentSetRowSchema),
  equipment_specialitys: z.array(Wp10EquipmentSpecialityRowSchema),
  equipment_forge_bonuss: z.array(Wp10EquipmentForgeBonusRowSchema),
  equipment_forge_chances: z.array(Wp10EquipmentForgeChanceRowSchema),
  equipment_forge_costs: z.array(Wp10EquipmentForgeCostRowSchema),
  equipment_forge_exps: z.array(Wp10EquipmentForgeExpRowSchema),
  equipment_forge_params: z.array(Wp10EquipmentForgeParamRowSchema),
  equipment_forge_prices: z.array(Wp10EquipmentForgePriceRowSchema),
  equipment_forge_specs: z.array(Wp10EquipmentForgeSpecRowSchema),
  equipment_accessorys: z.array(Wp10EquipmentItemRowSchema),
  equipment_mains: z.array(Wp10EquipmentItemRowSchema),
  equipment_enchants: z.array(Wp10EquipmentEnchantRowSchema),
  equipment_exps: z.array(Wp10EquipmentExpRowSchema),
  equipment_rank_names: z.array(Wp10EquipmentRankNameRowSchema),
  equipment_slot_prices: z.array(Wp10EquipmentSlotPriceRowSchema),
  equipment_types: z.array(Wp10EquipmentTypeRowSchema),
  amulet_templates: z.array(Wp10AmuletTemplateRowSchema),
  amulet_qualitys: z.array(Wp10AmuletQualityRowSchema),
  amulet_ranks: z.array(Wp10AmuletRankRowSchema),
  amulet_specials: z.array(Wp10AmuletSpecialRowSchema),
  amulet_slot_opens: z.array(Wp10AmuletSlotOpenRowSchema),
  artifact_templates: z.array(Wp10ArtifactTemplateRowSchema),
  artifact_attributes: z.array(Wp10ArtifactAttributeRowSchema),
  artifact_attrib_params: z.array(Wp10ArtifactAttribParamRowSchema),
  artifact_luck_chances: z.array(Wp10ArtifactLuckChanceRowSchema),
  artifact_upgrades: z.array(Wp10ArtifactUpgradeRowSchema),
  artifact_forge_infos: z.array(Wp10ArtifactForgeInfoRowSchema),
  artifact_forge_growups: z.array(Wp10ArtifactForgeGrowupRowSchema),
  artifact_forge_requirements: z.array(Wp10ArtifactForgeRequirementRowSchema),
  artifact_upgrade_advanceds: z.array(Wp10ArtifactUpgradeAdvancedRowSchema),
  artifact_upgrade_advanced_exps: z.array(Wp10ArtifactExpBandRowSchema),
  artifact_upgrade_advanced_exp_golds: z.array(Wp10ArtifactExpBandRowSchema),
  artifact_zhihengs: z.array(Wp10ArtifactZhihengRowSchema),
  gem_types: z.array(Wp10GemTypeRowSchema),
  gem_colors: z.array(Wp10GemColorRowSchema),
  gem_templates: z.array(Wp10GemTemplateRowSchema),
  gem_propertys: z.array(Wp10GemPropertyRowSchema),
  gem_propertyfulls: z.array(Wp10GemPropertyRowSchema),
  gem_suits: z.array(Wp10GemSuitRowSchema),
  gem_sockets: z.array(Wp10GemSocketRowSchema),
  gem_slot_opens: z.array(Wp10GemSlotOpenRowSchema),
  gem_trains: z.array(Wp10GemTrainRowSchema),
  gem_grows: z.array(Wp10GemGrowRowSchema),
  gem_type_ratios: z.array(Wp10GemTypeRatioRowSchema),
  rune_templates: z.array(Wp10RuneTemplateRowSchema),
  rune_sets: z.array(Wp10RuneSetRowSchema),
  rune_scores: z.array(Wp10RuneScoreRowSchema),
  rune_namess: z.array(Wp10RuneNameRowSchema),
  tech_tree_node_templates: z.array(Wp10TechNodeTemplateRowSchema),
  tech_tree_node_infos: z.array(Wp10TechNodeInfoRowSchema),
  tech_tree_node_connects: z.array(Wp10TechConnectRowSchema),
  tech_classs: z.array(Wp10TechClassRowSchema),
  tech_consumes: z.array(Wp10TechConsumeRowSchema),
  tech_effect_types: z.array(Wp10TechEffectTypeRowSchema),
  techs: z.array(Wp10TechRowSchema),
  tech_tree_queue_buy_costs: z.array(Wp10TechQueueBuyCostRowSchema),
  tech_tree_queue_CDclear_costs: z.array(Wp10TechQueueCdClearCostRowSchema),
  tech_book_copy_settings: z.array(Wp10TechBookCopySettingRowSchema),
  enchant_dig_awards: z.array(Wp10EnchantDigAwardRowSchema),
  enchant_harvest_chances: z.array(Wp10EnchantHarvestChanceRowSchema),
enchant_harvest_golds: z.array(Wp10EnchantHarvestGoldRowSchema),
enchant_prices: z.array(Wp10EnchantPriceRowSchema),
enchant_times: z.array(Wp10EnchantTimeRowSchema),
enchant_vip_limits: z.array(Wp10EnchantVipLimitRowSchema),
enchant_silver_purchase: z.array(Wp10EnchantSilverPurchaseRowSchema),
enchant_stone_item: z.array(Wp10EnchantStoneItemRowSchema),
forge_material_costs: z.array(Wp10ForgeMaterialCostRowSchema),
amulet_forge_tool: z.array(Wp10AmuletForgeToolRowSchema),
gem_synthesis_recipes: z.array(Wp10GemSynthesisRecipeRowSchema),
  gem_train_materials: z.array(Wp10GemTrainMaterialRowSchema),
  gem_disassemble_materials: z.array(Wp10GemDisassembleMaterialRowSchema),
  rune_materials: z.array(Wp10RuneMaterialRowSchema),
rune_slot_rules: z.array(Wp10RuneSlotRuleRowSchema),
artifact_material_exchange: z.array(Wp10ArtifactMaterialExchangeRowSchema),
artifact_forge_levels: z.array(Wp10ArtifactForgeLevelRowSchema),
  artifactDowngrade: Wp10ArtifactDowngradeConfigSchema,
  orangeGemRemove: Wp10OrangeGemRemoveConfigSchema,
});
export type Wp10Tables = z.infer<typeof Wp10TablesSchema>;

export const Wp10SeedSchema = z.object({
  version: z.literal(1),
  sourceSummary: z.record(z.string(), NonNegInt),
  meta: Wp10SeedMetaSchema,
  tables: Wp10TablesSchema,
});
export type Wp10Seed = z.infer<typeof Wp10SeedSchema>;

/* -------------------------------------------------------------------------- */
/* 3. Catalog API 契约（不包含 1,200 节点明细，节点由 /tech-tree/branch 按需下发） */
/* -------------------------------------------------------------------------- */

export const Wp10EquipmentSectionSchema = z.object({
  sets: z.array(Wp10EquipmentSetRowSchema),
  specialitys: z.array(Wp10EquipmentSpecialityRowSchema),
  forge: z.object({
    bonusses: z.array(Wp10EquipmentForgeBonusRowSchema),
    chances: z.array(Wp10EquipmentForgeChanceRowSchema),
    costs: z.array(Wp10EquipmentForgeCostRowSchema),
    exps: z.array(Wp10EquipmentForgeExpRowSchema),
    params: z.array(Wp10EquipmentForgeParamRowSchema),
    prices: z.array(Wp10EquipmentForgePriceRowSchema),
    specs: z.array(Wp10EquipmentForgeSpecRowSchema),
  }),
  accessories: z.array(Wp10EquipmentItemRowSchema),
  mains: z.array(Wp10EquipmentItemRowSchema),
  enchants: z.array(Wp10EquipmentEnchantRowSchema),
  equipmentExps: z.array(Wp10EquipmentExpRowSchema),
  rankNames: z.array(Wp10EquipmentRankNameRowSchema),
  slotPrices: z.array(Wp10EquipmentSlotPriceRowSchema),
  types: z.array(Wp10EquipmentTypeRowSchema),
});
export type Wp10EquipmentSection = z.infer<typeof Wp10EquipmentSectionSchema>;

export const Wp10AmuletSectionSchema = z.object({
  templates: z.array(Wp10AmuletTemplateRowSchema),
  qualitys: z.array(Wp10AmuletQualityRowSchema),
  ranks: z.array(Wp10AmuletRankRowSchema),
  specials: z.array(Wp10AmuletSpecialRowSchema),
  slotOpens: z.array(Wp10AmuletSlotOpenRowSchema),
  forgeToolTableAvailable: z.boolean(),
});
export type Wp10AmuletSection = z.infer<typeof Wp10AmuletSectionSchema>;

export const Wp10ArtifactSectionSchema = z.object({
  templates: z.array(Wp10ArtifactTemplateRowSchema),
  attributes: z.array(Wp10ArtifactAttributeRowSchema),
  attribParams: z.array(Wp10ArtifactAttribParamRowSchema),
  luckChances: z.array(Wp10ArtifactLuckChanceRowSchema),
  upgrades: z.array(Wp10ArtifactUpgradeRowSchema),
  downgrade: Wp10ArtifactDowngradeConfigSchema,
  forgeInfos: z.array(Wp10ArtifactForgeInfoRowSchema),
  forgeGrowups: z.array(Wp10ArtifactForgeGrowupRowSchema),
  forgeRequirements: z.array(Wp10ArtifactForgeRequirementRowSchema),
  upgradeAdvanceds: z.array(Wp10ArtifactUpgradeAdvancedRowSchema),
  upgradeAdvancedExps: z.array(Wp10ArtifactExpBandRowSchema),
  upgradeAdvancedExpGolds: z.array(Wp10ArtifactExpBandRowSchema),
  zhihengs: z.array(Wp10ArtifactZhihengRowSchema),
});
export type Wp10ArtifactSection = z.infer<typeof Wp10ArtifactSectionSchema>;

export const Wp10GemSectionSchema = z.object({
  types: z.array(Wp10GemTypeRowSchema),
  colors: z.array(Wp10GemColorRowSchema),
  templates: z.array(Wp10GemTemplateRowSchema),
  propertys: z.array(Wp10GemPropertyRowSchema),
  propertyfulls: z.array(Wp10GemPropertyRowSchema),
  suits: z.array(Wp10GemSuitRowSchema),
  sockets: z.array(Wp10GemSocketRowSchema),
  slotOpens: z.array(Wp10GemSlotOpenRowSchema),
  trains: z.array(Wp10GemTrainRowSchema),
  grows: z.array(Wp10GemGrowRowSchema),
  typeRatios: z.array(Wp10GemTypeRatioRowSchema),
  orangeRemove: Wp10OrangeGemRemoveConfigSchema,
});
export type Wp10GemSection = z.infer<typeof Wp10GemSectionSchema>;

export const Wp10RuneSectionSchema = z.object({
  templates: z.array(Wp10RuneTemplateRowSchema),
  sets: z.array(Wp10RuneSetRowSchema),
  scores: z.array(Wp10RuneScoreRowSchema),
  namess: z.array(Wp10RuneNameRowSchema),
});
export type Wp10RuneSection = z.infer<typeof Wp10RuneSectionSchema>;

export const Wp10TechBranchSummarySchema = z.object({
  branch: PosInt,
  label: z.string(),
  nodeCount: NonNegInt,
  treeCount: NonNegInt,
  trees: z.array(PosInt),
  minReqLevel: OptInt,
  maxReqLevel: OptInt,
});
export type Wp10TechBranchSummary = z.infer<typeof Wp10TechBranchSummarySchema>;

export const Wp10TechSectionSchema = z.object({
  classes: z.array(Wp10TechClassRowSchema),
  effectTypes: z.array(Wp10TechEffectTypeRowSchema),
  techs: z.array(Wp10TechRowSchema),
  consumes: z.array(Wp10TechConsumeRowSchema),
  queueBuyCosts: z.array(Wp10TechQueueBuyCostRowSchema),
  queueCdClearCosts: z.array(Wp10TechQueueCdClearCostRowSchema),
  bookCopySettings: z.array(Wp10TechBookCopySettingRowSchema),
  treeSummary: z.object({
    totalNodes: NonNegInt,
    totalInfos: NonNegInt,
    totalConnects: NonNegInt,
    branches: z.array(Wp10TechBranchSummarySchema),
  }),
});
export type Wp10TechSection = z.infer<typeof Wp10TechSectionSchema>;

export const Wp10EnchantSectionSchema = z.object({
  digAwards: z.array(Wp10EnchantDigAwardRowSchema),
  harvestChances: z.array(Wp10EnchantHarvestChanceRowSchema),
  harvestGolds: z.array(Wp10EnchantHarvestGoldRowSchema),
  prices: z.array(Wp10EnchantPriceRowSchema),
  times: z.array(Wp10EnchantTimeRowSchema),
  vipLimits: z.array(Wp10EnchantVipLimitRowSchema),
  silverPurchase: z.array(Wp10EnchantSilverPurchaseRowSchema),
  stoneItemId: z.string().nullable(),
});
export type Wp10EnchantSection = z.infer<typeof Wp10EnchantSectionSchema>;

/** R3-B 养成闭环材料/规则分区：所有材料消耗数值来自配置表，前端据此展示需求。 */
export const Wp10MaterialSectionSchema = z.object({
  forgeCosts: z.array(Wp10ForgeMaterialCostRowSchema),
  amuletTools: z.array(Wp10AmuletForgeToolRowSchema),
  gemSynthesis: z.array(Wp10GemSynthesisRecipeRowSchema),
  gemTrain: z.array(Wp10GemTrainMaterialRowSchema),
  gemDisassemble: z.array(Wp10GemDisassembleMaterialRowSchema),
  runeMaterials: z.array(Wp10RuneMaterialRowSchema),
  runeSlotRules: z.array(Wp10RuneSlotRuleRowSchema),
  artifactExchange: z.array(Wp10ArtifactMaterialExchangeRowSchema),
  artifactForgeLevels: z.array(Wp10ArtifactForgeLevelRowSchema),
});
export type Wp10MaterialSection = z.infer<typeof Wp10MaterialSectionSchema>;

export const Wp10SeedMetaViewSchema = z.object({
  tableCounts: z.record(z.string(), NonNegInt),
  missingTables: z.array(z.string()),
  missingFields: z.record(z.string(), z.array(z.string())),
});

export const Wp10CatalogResponseSchema = z.object({
  version: z.literal(1),
  meta: Wp10SeedMetaViewSchema,
  equipment: Wp10EquipmentSectionSchema,
  amulet: Wp10AmuletSectionSchema,
  artifact: Wp10ArtifactSectionSchema,
  gem: Wp10GemSectionSchema,
  rune: Wp10RuneSectionSchema,
  tech: Wp10TechSectionSchema,
  enchant: Wp10EnchantSectionSchema,
  materials: Wp10MaterialSectionSchema,
});
export type Wp10CatalogResponse = z.infer<typeof Wp10CatalogResponseSchema>;

/* -------------------------------------------------------------------------- */
/* 4. 玩家状态与公共结果契约                                                   */
/* -------------------------------------------------------------------------- */

export const Wp10PercentageSummarySchema = z.object({
  hpPct: z.number().default(0),
  atkPct: z.number().default(0),
  defPct: z.number().default(0),
  speedPct: z.number().default(0),
  critRateBonus: z.number().default(0),
  critDamageBonus: z.number().default(0),
  blockRateBonus: z.number().default(0),
  dodgeRateBonus: z.number().default(0),
  dmgBonus: z.number().default(0),
  dmgReduction: z.number().default(0),
  initRage: z.number().default(0),
});
export type Wp10PercentageSummary = z.infer<typeof Wp10PercentageSummarySchema>;

export const Wp10ComputedBonusSummarySchema = z.object({
  flatBonuses: z.array(StatBonusSchema),
  percentageBonuses: Wp10PercentageSummarySchema,
  activeSetIds: z.array(PosInt),
  specialityIds: z.array(PosInt),
  heroicWill: z.boolean(),
});
export type Wp10ComputedBonusSummary = z.infer<typeof Wp10ComputedBonusSummarySchema>;

export const Wp10EquipmentViewSchema = z.object({
  id: IdSchema,
  kind: z.enum(['EQUIPMENT']),
  templateId: z.string().min(1),
  name: z.string(),
  slot: z.string(),
  equipmentType: PosInt,
  quality: PosInt,
  setId: NonNegInt,
  specialityId: z.number().int().positive().nullable(),
  rank: PosInt,
  forgeLevel: NonNegInt,
  forgeExp: NonNegInt,
  enhanceLevel: NonNegInt,
  equippedHeroId: z.string().nullable(),
  locked: z.boolean(),
});
export type Wp10EquipmentView = z.infer<typeof Wp10EquipmentViewSchema>;

export const Wp10AmuletViewSchema = z.object({
  id: IdSchema,
  templateId: PosInt,
  name: z.string(),
  quality: PosInt,
  rank: PosInt,
  rankName: z.string(),
  maxSockets: PosInt,
  socketOpens: NonNegInt,
  forgeCount: NonNegInt,
  specialId: z.number().int().positive().nullable(),
  specialEffectIds: z.array(PosInt),
  activeGemSuitId: z.string().nullable(),
  equippedHeroId: z.string().nullable(),
  socketedGemIds: z.array(IdSchema),
});
export type Wp10AmuletView = z.infer<typeof Wp10AmuletViewSchema>;

export const Wp10ArtifactViewSchema = z.object({
  id: IdSchema,
  templateId: PosInt,
  name: z.string(),
  quality: PosInt,
  level: PosInt,
  exp: NonNegInt,
  nextLevelExp: NonNegInt,
  maxLevel: PosInt,
  forgeLevel: NonNegInt,
  equippedHeroId: z.string().nullable(),
  inheritCount: NonNegInt,
  zhihengCount: NonNegInt,
  lastZhihengAt: z.number().int().nullable(),
});
export type Wp10ArtifactView = z.infer<typeof Wp10ArtifactViewSchema>;

export const Wp10GemViewSchema = z.object({
  id: IdSchema,
  templateId: PosInt,
  name: z.string(),
  quality: PosInt,
  color: NonNegInt,
  level: PosInt,
  exp: NonNegInt,
  nextLevelExp: NonNegInt,
  maxLevel: PosInt,
  equippedAmuletId: z.string().nullable(),
  socketIndex: z.number().int().min(0).nullable(),
});
export type Wp10GemView = z.infer<typeof Wp10GemViewSchema>;

export const Wp10RuneViewSchema = z.object({
  id: IdSchema,
  templateId: PosInt,
  name: z.string(),
  runeType: PosInt,
  rank: PosInt,
  level: PosInt,
  equippedHeroId: z.string().nullable(),
  slotIndex: z.number().int().min(0).max(7).nullable(),
});
export type Wp10RuneView = z.infer<typeof Wp10RuneViewSchema>;

export const Wp10TechQueueEntrySchema = z.object({
  nodeId: PosInt,
  targetLevel: PosInt,
  startedAt: z.number().int().min(0),
  finishAt: z.number().int().min(0),
});
export type Wp10TechQueueEntry = z.infer<typeof Wp10TechQueueEntrySchema>;

export const Wp10TechTreeStateSchema = z.object({
  techNodes: z.record(z.string(), NonNegInt),
  techQueue: z.array(Wp10TechQueueEntrySchema),
  techQueueSlots: PosInt,
  techQueueBuys: NonNegInt,
  techCdClearCount: NonNegInt,
  techTotalLevels: NonNegInt,
  techPercentageBonuses: Wp10PercentageSummarySchema,
});
export type Wp10TechTreeState = z.infer<typeof Wp10TechTreeStateSchema>;

export const Wp10PlayerStateSchema = Wp10TechTreeStateSchema.extend({
  playerId: IdSchema,
  equipment: z.array(Wp10EquipmentViewSchema),
  amulets: z.array(Wp10AmuletViewSchema),
  artifacts: z.array(Wp10ArtifactViewSchema),
  gems: z.array(Wp10GemViewSchema),
  runes: z.array(Wp10RuneViewSchema),
  /** 玩家背包中与 WP10 养成相关的材料数量（itemId → quantity，含 0 项以便前端展示）。 */
  materials: z.record(z.string(), NonNegInt),
  /**
   * 08 采石（EnchantUI）状态：对应原版角色字段 enchant_stone / enchant_pick / gold_pick_times /
   * buy_silverpick / enchant_double / enchant_no_dragon / enchant_dragon_protect，并在每日 05:00（东八区）重置。
   */
  enchant: z.object({
    dayKey: z.string(),
    goldPickTimes: NonNegInt,
    goldenHarvestTimes: NonNegInt,
    sliverPick: NonNegInt,
    buySilverPick: NonNegInt,
    buySilverLimit: NonNegInt,
    enchantDouble: NonNegInt,
    noDragon: NonNegInt,
    dragonProtectPending: z.boolean(),
    stoneCount: NonNegInt,
    vipLevel: NonNegInt,
    inWindow: z.boolean(),
    windowId: OptInt,
    digCount: NonNegInt,
    goldDigCount: NonNegInt,
  }),
  /** 10 符石已开启的扩展孔位下标（升序）。 */
  runeSlots: z.array(NonNegInt),
  activeSetsByHeroId: z.record(z.string(), z.array(PosInt)),
  heroicWillHeroIds: z.array(IdSchema),
  bonusesByHeroId: z.record(z.string(), Wp10ComputedBonusSummarySchema),
});
export type Wp10PlayerState = z.infer<typeof Wp10PlayerStateSchema>;

export const Wp10StateResponseSchema = z.object({ state: Wp10PlayerStateSchema });
export type Wp10StateResponse = z.infer<typeof Wp10StateResponseSchema>;

export const Wp10MutationResponseSchema = z.object({
  state: Wp10PlayerStateSchema,
  playerState: PlayerStateResponseSchema.optional(),
  message: z.string().min(1),
  result: z.record(z.string(), z.unknown()).optional(),
});
export type Wp10MutationResponse = z.infer<typeof Wp10MutationResponseSchema>;

export const Wp10EquipmentSetsResponseSchema = z.object({
  sets: z.array(
    z.object({
      setId: PosInt,
      specialityId: OptInt,
      name: z.string(),
      description: z.string(),
      requiredPieces: PosInt,
      flatBonuses: z.array(StatBonusSchema),
      percentageBonuses: Wp10PercentageSummarySchema,
      heroicWill: z.boolean(),
    }),
  ),
  activeSetsByHeroId: z.record(z.string(), z.array(PosInt)),
  equippedCountBySet: z.record(z.string(), NonNegInt),
});
export type Wp10EquipmentSetsResponse = z.infer<typeof Wp10EquipmentSetsResponseSchema>;

/* -------------------------------------------------------------------------- */
/* 5. 科技树按分支懒加载 API 契约                                              */
/* -------------------------------------------------------------------------- */

export const Wp10TechBranchesResponseSchema = z.object({
  branches: z.array(Wp10TechBranchSummarySchema),
  totalNodes: NonNegInt,
});
export type Wp10TechBranchesResponse = z.infer<typeof Wp10TechBranchesResponseSchema>;

export const Wp10TechBranchNodeSchema = z.object({
  id: PosInt,
  uiId: PosInt,
  branch: PosInt,
  maxLevel: PosInt,
  reqLevel: OptInt,
  icon: OptInt,
  treeIds: z.array(PosInt),
  prerequisiteIds: z.array(PosInt),
  childIds: z.array(PosInt),
  primaryType: z.string().nullable(),
  primaryParam: z.number().nullable(),
  cdTimeSec: NonNegInt,
  currentLevel: NonNegInt,
});
export type Wp10TechBranchNode = z.infer<typeof Wp10TechBranchNodeSchema>;

export const Wp10TechBranchResponseSchema = z.object({
  branch: PosInt,
  label: z.string(),
  total: NonNegInt,
  offset: NonNegInt,
  limit: PosInt,
  nodes: z.array(Wp10TechBranchNodeSchema),
});
export type Wp10TechBranchResponse = z.infer<typeof Wp10TechBranchResponseSchema>;

export const Wp10TechNodeDetailResponseSchema = z.object({
  node: Wp10TechBranchNodeSchema,
  levels: z.array(
    z.object({
      level: PosInt,
      type: z.string(),
      param: z.number(),
      cdTimeSec: NonNegInt,
      cost: z.object({ copper: NonNegInt, spirit: NonNegInt }),
      tooltip: OptInt,
    }),
  ),
  currentLevel: NonNegInt,
});
export type Wp10TechNodeDetailResponse = z.infer<typeof Wp10TechNodeDetailResponseSchema>;

/* -------------------------------------------------------------------------- */
/* 6. 请求体 Schema                                                           */
/* -------------------------------------------------------------------------- */

export const Wp10ForgeEquipmentRequestSchema = z
  .object({
    equipmentId: IdSchema,
    lockCount: z.number().int().min(0).max(2).optional(),
  })
  .strict();
export type Wp10ForgeEquipmentRequest = z.infer<typeof Wp10ForgeEquipmentRequestSchema>;

export const Wp10BatchForgeEquipmentRequestSchema = z
  .object({
    equipmentIds: z.array(IdSchema).min(1).max(20),
    lockCount: z.number().int().min(0).max(2).optional(),
  })
  .strict();
export type Wp10BatchForgeEquipmentRequest = z.infer<typeof Wp10BatchForgeEquipmentRequestSchema>;

export const Wp10ForgeExchangeRequestSchema = z
  .object({ equipmentId: IdSchema, count: z.number().int().min(1).max(99).optional() })
  .strict();
export type Wp10ForgeExchangeRequest = z.infer<typeof Wp10ForgeExchangeRequestSchema>;

export const Wp10EquipEquipmentRequestSchema = z
  .object({ heroId: IdSchema.nullable() })
  .strict();
export type Wp10EquipEquipmentRequest = z.infer<typeof Wp10EquipEquipmentRequestSchema>;

export const Wp10AmuletExchangeRequestSchema = z
  .object({ templateId: PosInt })
  .strict();
export type Wp10AmuletExchangeRequest = z.infer<typeof Wp10AmuletExchangeRequestSchema>;

export const Wp10AmuletEquipRequestSchema = z
  .object({ heroId: IdSchema.nullable() })
  .strict();
export type Wp10AmuletEquipRequest = z.infer<typeof Wp10AmuletEquipRequestSchema>;

export const Wp10ArtifactExchangeRequestSchema = z
  .object({ templateId: PosInt })
  .strict();
export type Wp10ArtifactExchangeRequest = z.infer<typeof Wp10ArtifactExchangeRequestSchema>;

export const Wp10ArtifactInheritRequestSchema = z
  .object({ sourceArtifactId: IdSchema })
  .strict();
export type Wp10ArtifactInheritRequest = z.infer<typeof Wp10ArtifactInheritRequestSchema>;

export const Wp10ArtifactEquipRequestSchema = z
  .object({ heroId: IdSchema.nullable() })
  .strict();
export type Wp10ArtifactEquipRequest = z.infer<typeof Wp10ArtifactEquipRequestSchema>;

/** 12 法宝降级：`useGold=true` 消耗元宝按原版 100% 返还；缺省 false 走免费 90% 返还。 */
export const Wp10ArtifactDowngradeRequestSchema = z
  .object({ useGold: z.boolean().optional() })
  .strict();
export type Wp10ArtifactDowngradeRequest = z.infer<typeof Wp10ArtifactDowngradeRequestSchema>;

/** 09 煌彩宝石摘除：`useGold=true` 消耗元宝（×6.5 碎片）；缺省 false 走免费档（×5 碎片，向后兼容）。 */
export const Wp10OrangeGemRemoveRequestSchema = z
  .object({ useGold: z.boolean().optional() })
  .strict();
export type Wp10OrangeGemRemoveRequest = z.infer<typeof Wp10OrangeGemRemoveRequestSchema>;

export const Wp10GemTrainRequestSchema = z
  .object({ trainId: PosInt.optional() })
  .strict();
export type Wp10GemTrainRequest = z.infer<typeof Wp10GemTrainRequestSchema>;

export const Wp10GemPlaceRequestSchema = z
  .object({ amuletId: IdSchema, socketIndex: z.number().int().min(0).max(11) })
  .strict();
export type Wp10GemPlaceRequest = z.infer<typeof Wp10GemPlaceRequestSchema>;

export const Wp10GemSuitActivateRequestSchema = z
  .object({ amuletId: IdSchema, suitId: z.string().min(1).max(64).nullable() })
  .strict();
export type Wp10GemSuitActivateRequest = z.infer<typeof Wp10GemSuitActivateRequestSchema>;

export const Wp10RuneFuseRequestSchema = z
  .object({ materialRuneIds: z.array(IdSchema).min(1).max(2) })
  .strict();
export type Wp10RuneFuseRequest = z.infer<typeof Wp10RuneFuseRequestSchema>;

export const Wp10RuneEquipRequestSchema = z
  .object({ heroId: IdSchema, slotIndex: z.number().int().min(0).max(7) })
  .strict();
export type Wp10RuneEquipRequest = z.infer<typeof Wp10RuneEquipRequestSchema>;

export const Wp10RuneRapidUpRequestSchema = z
  .object({ targetRank: z.number().int().min(2).max(10) })
  .strict();
export type Wp10RuneRapidUpRequest = z.infer<typeof Wp10RuneRapidUpRequestSchema>;

export const Wp10TechNodeUpRequestSchema = z
  .object({ queue: z.boolean().optional() })
  .strict();
export type Wp10TechNodeUpRequest = z.infer<typeof Wp10TechNodeUpRequestSchema>;

export const Wp10TechBranchQuerySchema = z.object({
  branch: z.coerce.number().int().positive(),
  offset: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(120).default(60),
});
export type Wp10TechBranchQuery = z.infer<typeof Wp10TechBranchQuerySchema>;

/* -------------------------------------------------------------------------- */
/* 6b. R3-B 养成闭环请求体 Schema                                             */
/* -------------------------------------------------------------------------- */

/** 08 装备附魔：路径参数为装备 id，无请求体。 */
export const Wp10EnchantEquipmentRequestSchema = z.object({}).strict();
export type Wp10EnchantEquipmentRequest = z.infer<typeof Wp10EnchantEquipmentRequestSchema>;

/** 08 采石·银镐单抽（原版 CSEnchantDigSliver_0x339 / cs_enchant_dig_sliver）：无请求体。 */
export const Wp10EnchantDigSliverRequestSchema = z.object({}).strict();
export type Wp10EnchantDigSliverRequest = z.infer<typeof Wp10EnchantDigSliverRequestSchema>;

/** 08 采石·金镐单抽（原版 CSEnchantDigGoldNew_0x33C）：无请求体，花费由 enchant_harvest_golds 按 gold_pick_times 计算。 */
export const Wp10EnchantDigGoldRequestSchema = z.object({}).strict();
export type Wp10EnchantDigGoldRequest = z.infer<typeof Wp10EnchantDigGoldRequestSchema>;

/** 08 采石·金镐连抽（原版 CSEnchantDigGoldMany_0x33A）：times 1..150 且不得超过当日剩余金镐次数。 */
export const Wp10EnchantDigGoldManyRequestSchema = z
  .object({ times: z.number().int().min(1).max(150) })
  .strict();
export type Wp10EnchantDigGoldManyRequest = z.infer<typeof Wp10EnchantDigGoldManyRequestSchema>;

/** 08 采石·龙脉保护（原版 CSEnchantDragonProtect_0x33B）：protect=true 保留龙脉按 0 层结算，false 放弃龙脉按当前层数结算。 */
export const Wp10EnchantDragonProtectRequestSchema = z.object({ protect: z.boolean() }).strict();
export type Wp10EnchantDragonProtectRequest = z.infer<typeof Wp10EnchantDragonProtectRequestSchema>;

/** 08 采石·购买银镐（原版 cs_buysilver → SCBuySilver_0x177）：无请求体，价格取 enchant_silver_purchase。 */
export const Wp10BuySilverPickRequestSchema = z.object({}).strict();
export type Wp10BuySilverPickRequest = z.infer<typeof Wp10BuySilverPickRequestSchema>;

/** 09 宝石合成：按目标品质消耗宝石精华与铜钱，结果为随机一颗该品质宝石模板。 */
export const Wp10GemSynthesizeRequestSchema = z
  .object({ quality: z.number().int().min(2).max(5) })
  .strict();
export type Wp10GemSynthesizeRequest = z.infer<typeof Wp10GemSynthesizeRequestSchema>;

/** 11 护符互换（原版 CSAmuletSwap_0x4D1）：把护符移到目标武将槽位，目标武将原有护符随之换位/卸下。 */
export const Wp10AmuletSwapRequestSchema = z.object({ heroId: IdSchema }).strict();
export type Wp10AmuletSwapRequest = z.infer<typeof Wp10AmuletSwapRequestSchema>;

/** 10 符石兑换：消耗符石碎片与铜钱换取指定类型 1 阶符石。 */
export const Wp10RuneExchangeRequestSchema = z
  .object({
    runeType: z.number().int().min(1).max(9),
    count: z.number().int().min(1).max(20).optional(),
  })
  .strict();
export type Wp10RuneExchangeRequest = z.infer<typeof Wp10RuneExchangeRequestSchema>;

/** 10 符石开孔：开启指定扩展孔位（下标从 base_slots 起）。 */
export const Wp10RuneSlotOpenRequestSchema = z
  .object({ slotIndex: z.number().int().min(0).max(7) })
  .strict();
export type Wp10RuneSlotOpenRequest = z.infer<typeof Wp10RuneSlotOpenRequestSchema>;

/** 12 法宝精魄兑换：消耗铜钱换取法宝精魄。 */
export const Wp10ArtifactMaterialExchangeRequestSchema = z
  .object({ count: z.number().int().min(1).max(99).optional() })
  .strict();
export type Wp10ArtifactMaterialExchangeRequest = z.infer<
  typeof Wp10ArtifactMaterialExchangeRequestSchema
>;

/** 12 法宝锻造：路径参数为法宝 id，无请求体。 */
export const Wp10ArtifactForgeRequestSchema = z.object({}).strict();
export type Wp10ArtifactForgeRequest = z.infer<typeof Wp10ArtifactForgeRequestSchema>;

/* -------------------------------------------------------------------------- */
/* 7. 轻量辅助（类型守卫）                                                     */
/* -------------------------------------------------------------------------- */

export function isWp10EquipmentSetRow(row: unknown): row is Wp10EquipmentSetRow {
  return Wp10EquipmentSetRowSchema.safeParse(row).success;
}
