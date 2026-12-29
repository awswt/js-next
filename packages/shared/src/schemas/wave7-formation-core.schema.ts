/**
 * 阶段 7 · 06 洛书阵核拼图共享 Zod 契约（T7-B1）。
 * 权威出处：PHASE-7-TASK-LIST.md §三 T7-B1 第 2524–2543 行。
 */
import { z } from 'zod';
import { FORMATION_EFFECT_KEYS } from '../formulas/formations.js';

export const FormationCoreEffectKeySchema = z.enum(FORMATION_EFFECT_KEYS);

export const FormationCoreEffectsSchema = z.object({
  critRate: z.number(),
  hitRate: z.number(),
  dmgReduction: z.number(),
  blockRate: z.number(),
  dodgeRate: z.number(),
  dmgBonus: z.number(),
  critResist: z.number(),
  counterRate: z.number(),
  initiative: z.number(),
});

/** 种子文件 data/tables/seed/wave7-formation-core.json 的契约。 */
export const FormationCoreSeedSchema = z.object({
  sourceNote: z.string().min(1),
  board: z.object({
    width: z.number().int().min(2).max(8),
    height: z.number().int().min(2).max(8),
    maxBagSize: z.number().int().min(1).max(1000),
    mainNodeMultiplier: z.number().positive(),
    cells: z
      .array(
        z.object({
          x: z.number().int().min(0),
          y: z.number().int().min(0),
          location: z.number().int().min(0),
          isMain: z.boolean(),
        }),
      )
      .min(1),
  }),
  pieces: z
    .array(
      z.object({
        id: z.number().int().min(1),
        pieceType: z.number().int().min(1),
        rank: z.number().int().min(1).max(5),
        name: z.string().min(1).max(40),
        attribute: FormationCoreEffectKeySchema,
        baseValue: z.number().positive(),
        shape: z.array(z.tuple([z.number().int(), z.number().int()])).min(1),
      }),
    )
    .min(1),
  initialization: z
    .array(
      z.object({
        pieceType: z.number().int().min(1),
        initialParam: z.number().int().min(1),
        count: z.number().int().min(1),
      }),
    )
    .min(1),
  firstUnlockBonus: z.object({ formationSetCurrency: z.number().int().nonnegative() }),
  upgrades: z
    .array(
      z.object({
        idlevel: z.number().int().min(1),
        piece_type: z.number().int().min(1),
        param: z.number().positive(),
        active_limit_break: z.number().int().min(0),
      }),
    )
    .min(1),
  upgradeResources: z
    .array(
      z.object({
        id: z.number().int(),
        level: z.number().int().min(1),
        need_treasure: z.number().int(),
        param0: z.number().int(),
        param1: z.number().int().nonnegative(),
      }),
    )
    .min(1),
  maxPieceLevel: z.number().int().min(2).max(100),
  maxLimitBreak: z.number().int().min(0).max(20),
  limitBreakEffectMultPerStage: z.number().nonnegative(),
  limitBreakResources: z
    .array(
      z.object({
        id: z.number().int(),
        targetStage: z.number().int().min(1),
        need_treasure: z.number().int(),
        param0: z.number().int(),
        param1: z.number().int().nonnegative(),
      }),
    )
    .min(1),
  decomposeRule: z.object({
    baseByRank: z.number().int().nonnegative(),
    perLevelExtra: z.number().int().nonnegative(),
  }),
  forgeCost: z.object({
    copper: z.number().int().nonnegative(),
    spirit: z.number().int().nonnegative(),
  }),
  forgeWeights: z
    .array(
      z.object({
        pieceId: z.number().int().min(1),
        weight: z.number().int().min(1),
      }),
    )
    .min(1),
  unlockFeature: z.string().min(1),
  unlockMinLevel: z.number().int().min(1),
});

export const FormationCorePlaceRequestSchema = z.object({
  pieceUid: z.string().min(1).max(96),
  nodeX: z.number().int().min(0).max(3),
  nodeY: z.number().int().min(0).max(3),
  rotated: z.number().int().min(0).max(3),
});

export const FormationCoreRemoveRequestSchema = z.object({
  pieceUid: z.string().min(1).max(96),
});

const RequestIdSchema = z.string().min(8).max(64);

export const FormationCoreUpgradeRequestSchema = z.object({
  pieceUid: z.string().min(1).max(96),
  requestId: RequestIdSchema,
});

export const FormationCoreLimitBreakRequestSchema = z.object({
  requestId: RequestIdSchema,
});

export const FormationCoreDecomposeRequestSchema = z.object({
  pieceUid: z.string().min(1).max(96),
  requestId: RequestIdSchema,
});

export const FormationCoreForgeRequestSchema = z.object({
  requestId: RequestIdSchema,
});

const CoordPairSchema = z.array(z.number().int()).length(2);

export const FormationCoreCostItemSchema = z.object({
  needTreasure: z.number().int(),
  label: z.string().min(1),
  amount: z.number().int().nonnegative(),
});

export const FormationCorePieceViewSchema = z.object({
  pieceUid: z.string().min(1),
  pieceId: z.number().int(),
  pieceType: z.number().int(),
  name: z.string().min(1),
  rank: z.number().int(),
  attribute: FormationCoreEffectKeySchema,
  attributeLabel: z.string().min(1),
  baseValue: z.number(),
  currentValue: z.number(),
  shape: z.array(CoordPairSchema).min(1),
  level: z.number().int(),
  nodeX: z.number().int(),
  nodeY: z.number().int(),
  rotated: z.number().int().min(0).max(3),
  placed: z.number().int().min(0).max(1),
  occupiedCells: z.array(CoordPairSchema),
  nextLevelValue: z.number().nullable(),
  upgradeCosts: z.array(FormationCoreCostItemSchema),
  canUpgrade: z.boolean(),
  upgradeBlockReason: z.string().nullable(),
  /** 分解可返还的洛书精华数量（用于前端二次确认展示，公式与服务端一致） */
  decomposeRefund: z.number().int().nonnegative(),
});

export const FormationCoreStateResponseSchema = z.object({
  now: z.number().int().nonnegative(),
  board: z.object({
    width: z.number().int().min(2),
    height: z.number().int().min(2),
    maxBagSize: z.number().int().min(1),
    mainNodeMultiplier: z.number().positive(),
  }),
  forgeCost: z.object({
    copper: z.number().int().nonnegative(),
    spirit: z.number().int().nonnegative(),
  }),
  level: z.number().int().nonnegative(),
  activeLimitBreak: z.number().int().nonnegative(),
  maxLimitBreak: z.number().int().nonnegative(),
  formationSetCurrency: z.number().int().nonnegative(),
  copper: z.number().int(),
  spirit: z.number().int(),
  pieces: z.array(FormationCorePieceViewSchema),
  effects: FormationCoreEffectsSchema,
  limitBreakNext: z
    .object({
      targetStage: z.number().int().min(1),
      costs: z.array(FormationCoreCostItemSchema),
      canBreak: z.boolean(),
      blockReason: z.string().nullable(),
    })
    .nullable(),
  actionMessage: z.string().optional(),
});

export type FormationCoreSeed = z.infer<typeof FormationCoreSeedSchema>;
export type FormationCorePieceView = z.infer<typeof FormationCorePieceViewSchema>;
export type FormationCoreStateResponse = z.infer<typeof FormationCoreStateResponseSchema>;
export type FormationCorePlaceRequest = z.infer<typeof FormationCorePlaceRequestSchema>;
export type FormationCoreRemoveRequest = z.infer<typeof FormationCoreRemoveRequestSchema>;
export type FormationCoreUpgradeRequest = z.infer<typeof FormationCoreUpgradeRequestSchema>;
export type FormationCoreLimitBreakRequest = z.infer<typeof FormationCoreLimitBreakRequestSchema>;
export type FormationCoreDecomposeRequest = z.infer<typeof FormationCoreDecomposeRequestSchema>;
export type FormationCoreForgeRequest = z.infer<typeof FormationCoreForgeRequestSchema>;
