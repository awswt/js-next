/**
 * R3-C Ch.25（科技树 · 兵书残卷）共享契约：状态视图 / 研究请求与响应。
 *
 * 所有数值均来自原版配置表（wp10-equipment-tech 种子：tech_tree_node_templates /
 * tech_tree_node_infos），本文件只定义结构，不携带任何数值。
 */
import { z } from 'zod';

const NonNegativeInt = z.number().int().min(0);
const PositiveInt = z.number().int().positive();

/** 一次科技研究的消耗预览：铜钱 + 灵气 + 兵书残卷（残卷来自 cost_treasure_type2=138 行）。 */
export const R3cTechCostSchema = z.object({
  copper: NonNegativeInt,
  spirit: NonNegativeInt,
  scrolls: NonNegativeInt,
});
export type R3cTechCost = z.infer<typeof R3cTechCostSchema>;

export const R3cTechQueueEntryViewSchema = z.object({
  nodeId: PositiveInt,
  targetLevel: PositiveInt,
  startedAt: NonNegativeInt,
  finishAt: NonNegativeInt,
  remainingMs: NonNegativeInt,
});
export type R3cTechQueueEntryView = z.infer<typeof R3cTechQueueEntryViewSchema>;

export const R3cTechBlockedReasonSchema = z.enum([
  'NOT_FOUND',
  'MAX_LEVEL',
  'LEVEL_TOO_LOW',
  'PREREQUISITE',
  'NO_LEVEL_INFO',
  'ALREADY_QUEUED',
  'QUEUE_FULL',
  'INSUFFICIENT_RESOURCES',
]);
export type R3cTechBlockedReason = z.infer<typeof R3cTechBlockedReasonSchema>;

export const R3cTechNodeViewSchema = z.object({
  id: PositiveInt,
  branch: PositiveInt,
  branchLabel: z.string().min(1),
  /** 节点展示名：原版为文案 id（tooltip 表），此处沿用「分支名·效果类型」结构化拼接。 */
  name: z.string().min(1),
  uiId: PositiveInt,
  icon: PositiveInt,
  /** 原版 tech_tree_node_infos.type（spec_* 效果类型键，直接展示原键，不自造译名）。 */
  type: z.string().min(1),
  param: z.number(),
  maxLevel: PositiveInt,
  currentLevel: NonNegativeInt,
  reqLevel: NonNegativeInt.nullable(),
  prerequisiteIds: z.array(PositiveInt),
  missingPrerequisiteIds: z.array(PositiveInt),
  queued: z.boolean(),
  nextCost: R3cTechCostSchema.nullable(),
  cdTimeSec: NonNegativeInt,
  canResearch: z.boolean(),
  blockedReason: R3cTechBlockedReasonSchema.nullable(),
  blockedMessage: z.string().nullable(),
});
export type R3cTechNodeView = z.infer<typeof R3cTechNodeViewSchema>;

export const R3cTechBranchViewSchema = z.object({
  branch: PositiveInt,
  label: z.string().min(1),
  nodeCount: NonNegativeInt,
  researchedNodes: NonNegativeInt,
});
export type R3cTechBranchView = z.infer<typeof R3cTechBranchViewSchema>;

export const R3cTechStateResponseSchema = z.object({
  playerLevel: NonNegativeInt,
  scrolls: NonNegativeInt,
  queueSlots: PositiveInt,
  queue: z.array(R3cTechQueueEntryViewSchema),
  branches: z.array(R3cTechBranchViewSchema),
  nodes: z.array(R3cTechNodeViewSchema),
  totals: z.object({
    nodeCount: NonNegativeInt,
    researchedNodes: NonNegativeInt,
    totalLevels: NonNegativeInt,
  }),
});
export type R3cTechStateResponse = z.infer<typeof R3cTechStateResponseSchema>;

export const R3cTechResearchRequestSchema = z
  .object({
    nodeId: PositiveInt,
    queue: z.boolean().optional(),
  })
  .strict();
export type R3cTechResearchRequest = z.infer<typeof R3cTechResearchRequestSchema>;

export const R3cTechResearchResponseSchema = z.object({
  state: R3cTechStateResponseSchema,
  message: z.string().min(1),
  scrollsSpent: NonNegativeInt,
  result: z.record(z.string(), z.unknown()).optional(),
});
export type R3cTechResearchResponse = z.infer<typeof R3cTechResearchResponseSchema>;
