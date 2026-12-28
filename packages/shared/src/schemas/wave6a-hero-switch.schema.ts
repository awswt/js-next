/**
 * Wave 6A · T6A-3 武将互换 / 培养无损转换（CSGeneralSwitch_0x3A9 / SCGeneralSwitch_0x3A9）共享契约。
 * 纯契约文件：只依赖 zod 与同包 schema，严禁引入服务端运行时代码。
 */
import { z } from 'zod';
import { PlayerStateResponseSchema } from './api.schema.js';

export const HeroSwitchRequestSchema = z.object({
  /** 武将实例 id（player_heroes.id，非模板 templateId） */
  heroIdA: z.string().min(1).max(96),
  /** 武将实例 id（player_heroes.id，非模板 templateId） */
  heroIdB: z.string().min(1).max(96),
  /** 是否交换已穿戴装备（WP10 装备/护符/符石 + 旧 P5 装备/护符 + equipmentJson/amuletId），默认 true */
  swapEquipment: z.boolean().optional().default(true),
  /** 是否交换已穿戴法宝（WP10 法宝，连同法宝自身等级/经验/铸炼），默认 true */
  swapArtifact: z.boolean().optional().default(true),
});
export type HeroSwitchRequest = z.infer<typeof HeroSwitchRequestSchema>;

/** 聚魂培养摘要（WP9 player_souls 按武将绑定，互换时无损转移） */
export const HeroSwitchSoulSummarySchema = z.object({
  soulLevel: z.number().int().min(1),
  soulExp: z.number().int().min(0),
  blue: z.number().int().min(0),
  purple: z.number().int().min(0),
  orange: z.number().int().min(0),
  red: z.number().int().min(0),
  skillPoints: z.number().int().min(0),
  gatherLevel: z.number().int().min(1),
});
export type HeroSwitchSoulSummary = z.infer<typeof HeroSwitchSoulSummarySchema>;

/** 单侧武将在互换前/后的快照（before / after 同构，方便前端直接对比） */
export const HeroSwitchSidePreviewSchema = z.object({
  heroId: z.string(),
  templateId: z.string(),
  name: z.string(),
  level: z.number().int().min(1),
  exp: z.number().int().min(0),
  star: z.number().int().min(1),
  /** WP9 聚魂培养摘要（无记录时默认为 1 级且四色将魂为 0） */
  soul: HeroSwitchSoulSummarySchema.optional(),
  /** WP10 已穿戴装备件数 */
  equipmentCount: z.number().int().min(0),
  /** WP10 已穿戴装备实例 id（升序） */
  equipmentIds: z.array(z.string()),
  /** WP10 已穿戴护符实例 id（无则 null） */
  amuletId: z.string().nullable(),
  /** WP10 已穿戴法宝实例 id（无则 null） */
  artifactId: z.string().nullable(),
  /** 当前/互换后主阵型阵位下标（0..8；未上阵为空数组） */
  formationSlots: z.array(z.number().int().min(0).max(8)),
  /** 单将参考战力（computeCombatPower 基础属性口径，不含阵型倍率与临时光环） */
  combatPower: z.number().int().min(0),
});
export type HeroSwitchSidePreview = z.infer<typeof HeroSwitchSidePreviewSchema>;

export const HeroSwitchHeroPairPreviewSchema = z.object({
  before: HeroSwitchSidePreviewSchema,
  after: HeroSwitchSidePreviewSchema,
});
export type HeroSwitchHeroPairPreview = z.infer<typeof HeroSwitchHeroPairPreviewSchema>;

/** 阵位映射项：slot 为 0..8 阵位，heroId 为该阵位上的武将实例 id */
export const HeroSwitchFormationSlotRefSchema = z.object({
  slot: z.number().int().min(0).max(8),
  heroId: z.string(),
});

export const HeroSwitchFormationChangeSchema = z.object({
  /** 主阵型固定为 'main'；阵型预设为 formation_sets.id */
  formationId: z.string(),
  kind: z.enum(['main', 'preset']),
  name: z.string(),
  /** 该阵型全部非空上阵槽位（按 slot 升序） */
  before: z.array(HeroSwitchFormationSlotRefSchema),
  after: z.array(HeroSwitchFormationSlotRefSchema),
});
export type HeroSwitchFormationChange = z.infer<typeof HeroSwitchFormationChangeSchema>;

export const HeroSwitchPreviewResponseSchema = z.object({
  heroA: HeroSwitchHeroPairPreviewSchema,
  heroB: HeroSwitchHeroPairPreviewSchema,
  /** 所有包含 A 或 B（或引用发生变化）的主阵型/预设变化，不含完全未受影响的阵型 */
  formationChanges: z.array(HeroSwitchFormationChangeSchema),
  swapEquipment: z.boolean(),
  swapArtifact: z.boolean(),
});
export type HeroSwitchPreviewResponse = z.infer<typeof HeroSwitchPreviewResponseSchema>;

export const HeroSwitchResponseSchema = HeroSwitchPreviewResponseSchema.extend({
  ok: z.literal(true),
  combatPowerBefore: z.number(),
  combatPowerAfter: z.number(),
  /** settlePlayerState 最新玩家状态（含重算后的武将属性与阵容战力） */
  playerState: PlayerStateResponseSchema,
});
export type HeroSwitchResponse = z.infer<typeof HeroSwitchResponseSchema>;
