/**
 * Wave 6A · T6A-4 神格采矿（/divinity/*）共享 Zod 契约。
 * 零运行期环境依赖（仅 zod 与纯契约 schema），前后端共用。
 *
 * 槽位映射约定：
 * - `slotIndex` 为当日矿区守军槽位下标 `0..4`，对应 `defeatedMask` 的第 `slotIndex` 位（`1 << slotIndex`）；
 * - `idtroop` 为原版解码后 `god_bonuss.idtroop`（`0, 1, 2, 3, 4`，`god_bonuss` 数组下标 `slotIndex` 与之一一对应）；
 * - 挑战请求同时兼容 `slotIndex`（0..4）与 `idtroop`，二者均按精确值匹配；旧版未解码 `6/8` 请求安全落空，不保留跨版本进度（按 `date_key` 日切）。
 */
import { z } from 'zod';
import { BattleReportSchema } from '../battle/types.js';
import { RewardSchema } from './tables.schema.js';

export const DivinityPositionSchema = z.object({
  x: z.number(),
  y: z.number(),
  z: z.number(),
});
export type DivinityPosition = z.infer<typeof DivinityPositionSchema>;

export const DivinityGuardSchema = z.object({
  slotIndex: z.number().int().min(0).max(4),
  idtroop: z.number().int().nonnegative(),
  /** 守军等级：max(1, player.level - levelDown)。 */
  level: z.number().int().positive(),
  levelDown: z.number().int().nonnegative(),
  name: z.string().min(1),
  /** 该守军上阵的 3~5 名敌方武将 heroId（确定性生成，battle 与 state 完全一致）。 */
  heroIds: z.array(z.string().min(1)).min(1),
  defeated: z.boolean(),
  /** 胜利奖励神格石（`god_bonuss.stone`）。 */
  rewardStone: z.number().int().nonnegative(),
  /** 矿区当前剩余冷却毫秒（无冷却为 0）。 */
  cooldownRemainingMs: z.number().int().nonnegative(),
  /** 原版 campaign 83 对应守军的场景坐标参考。 */
  position: DivinityPositionSchema,
});
export type DivinityGuard = z.infer<typeof DivinityGuardSchema>;

export const DivinityStateResponseSchema = z.object({
  /** 矿区产量查询等级：max(minYieldLevel, player.level + (killall ? killallMineLevelBonus : 0))。 */
  mineLevel: z.number().int().positive(),
  /** 当前 mineLevel 对应的 god_yields.stone（单次基础收获产量）。 */
  baseStonePerHarvest: z.number().int().nonnegative(),
  /** VIP godHarvestTimes 每日收获次数上限。 */
  dailyHarvestLimit: z.number().int().positive(),
  harvestTimesUsed: z.number().int().nonnegative(),
  harvestRemaining: z.number().int().nonnegative(),
  /** 5 位 bitmask，bit i 表示下标 i 守军已被击败。 */
  defeatedMask: z.number().int().nonnegative(),
  killall: z.boolean(),
  cooldownUntil: z.number().int().nonnegative(),
  /** 战斗失败触发的冷却总时长配置（ms）。 */
  cooldownMs: z.number().int().nonnegative(),
  /** 当前剩余冷却毫秒。 */
  cooldownRemainingMs: z.number().int().nonnegative(),
  stoneBalance: z.number().int().nonnegative(),
  /** UTC 日期键 YYYY-MM-DD，跨日重置当日矿区进度。 */
  dateKey: z.string().min(1),
  guards: z.array(DivinityGuardSchema).length(5),
});
export type DivinityStateResponse = z.infer<typeof DivinityStateResponseSchema>;

export const DivinityBattleRequestSchema = z
  .object({
    idtroop: z.number().int().optional(),
    slotIndex: z.number().int().min(0).max(4).optional(),
  })
  .refine((value) => value.idtroop !== undefined || value.slotIndex !== undefined, {
    message: 'idtroop 或 slotIndex 至少提供一个',
  });
export type DivinityBattleRequest = z.infer<typeof DivinityBattleRequestSchema>;

export const DivinityBattleResponseSchema = z.object({
  won: z.boolean(),
  iswin: z.union([z.literal(0), z.literal(1)]),
  /** 实际挑战守军的 god_bonuss.idtroop。 */
  idtroop: z.number().int().nonnegative(),
  slotIndex: z.number().int().min(0).max(4),
  stoneGained: z.number().int().nonnegative(),
  killall: z.boolean(),
  cooldownUntil: z.number().int().nonnegative(),
  cooldownMs: z.number().int().nonnegative(),
  cooldownRemainingMs: z.number().int().nonnegative(),
  battleReport: BattleReportSchema,
  replayId: z.string().min(1).optional(),
  rewards: z.array(RewardSchema),
  state: DivinityStateResponseSchema,
});
export type DivinityBattleResponse = z.infer<typeof DivinityBattleResponseSchema>;

export const DivinityHarvestRequestSchema = z.object({
  /** 收获倍率档位 1..3（对应原版 DivinityHarvestUI 三档 i+1 倍产出），默认 1。 */
  harvestTimes: z.number().int().min(1).max(3).default(1),
});
export type DivinityHarvestRequest = z.infer<typeof DivinityHarvestRequestSchema>;
export type DivinityHarvestRequestInput = z.input<typeof DivinityHarvestRequestSchema>;

export const DivinityHarvestResponseSchema = z.object({
  goldConsume: z.number().int().nonnegative(),
  stoneOutput: z.number().int().nonnegative(),
  /** 本次请求的收获倍率档位（1..3）。 */
  harvestTimes: z.number().int().min(1).max(3),
  /** 最新今日已收获次数。 */
  harvestTimesUsed: z.number().int().nonnegative(),
  dailyHarvestLimit: z.number().int().positive(),
  stoneBalance: z.number().int().nonnegative(),
  state: DivinityStateResponseSchema,
});
export type DivinityHarvestResponse = z.infer<typeof DivinityHarvestResponseSchema>;
