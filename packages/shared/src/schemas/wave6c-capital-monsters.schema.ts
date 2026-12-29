/**
 * Wave 6C · T6C-3 主城清剿怪物 — 前后端共享契约（Zod）。
 *
 * 字段语义：
 * - id：原表 building_monsters.id 的字符串形式（'1' | '2' | '3' | '5' | '6'，刷新点 ID）；
 * - typeId：building_monster_types 的 id（原表首行缺省 id 视作 0）；
 * - status：active（存活，可战斗/可助战）→ defeated（已击败未清剿）→ cleared（已清剿领奖，当日不再刷新）；
 * - rewards：该怪物清剿时应发的奖励（服务端按原表字段与 bonus_ratio 计算，前端仅展示）。
 */
import { z } from 'zod';
import { BattleReportSchema } from '../battle/types.js';
import { RewardSchema } from './tables.schema.js';

const MonsterIdSchema = z.string().regex(/^\d+$/, '怪物刷新点 ID 必须为数字字符串');
const FriendIdSchema = z.string().trim().min(1).max(64);
const RewardListSchema = z.array(RewardSchema);

export const CapitalMonsterStatusSchema = z.enum(['active', 'defeated', 'cleared']);
export type CapitalMonsterStatus = z.infer<typeof CapitalMonsterStatusSchema>;

export const CapitalMonsterPositionSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  z: z.number().finite(),
});
export type CapitalMonsterPosition = z.infer<typeof CapitalMonsterPositionSchema>;

export const CapitalMonsterSchema = z.object({
  id: MonsterIdSchema,
  spawnId: z.number().int().positive(),
  areaId: z.number().int().nonnegative(),
  typeId: z.number().int().nonnegative(),
  typeName: z.string().min(1),
  modelName: z.string().min(1),
  bonusRatio: z.number().int().positive(),
  position: CapitalMonsterPositionSchema,
  rotation: CapitalMonsterPositionSchema,
  status: CapitalMonsterStatusSchema,
  hp: z.number().int().nonnegative(),
  maxHp: z.number().int().nonnegative(),
  spawnedAt: z.number().int().nonnegative(),
  dateKey: z.string().min(1),
  clearedAt: z.number().int().nonnegative().nullable(),
  rewards: RewardListSchema,
});
export type CapitalMonster = z.infer<typeof CapitalMonsterSchema>;

/* ------------------------------- 自己主城 ------------------------------- */

export const CapitalMonstersResponseSchema = z.object({
  dateKey: z.string().min(1),
  cycleStart: z.number().int().nonnegative(),
  nextRefreshAt: z.number().int().nonnegative(),
  cycleMs: z.number().int().positive(),
  monsters: z.array(CapitalMonsterSchema),
});
export type CapitalMonstersResponse = z.infer<typeof CapitalMonstersResponseSchema>;

export const CapitalMonsterRefreshRequestSchema = z.object({});
export type CapitalMonsterRefreshRequest = z.infer<typeof CapitalMonsterRefreshRequestSchema>;

export const CapitalMonsterRefreshResponseSchema = z.object({
  /** 本次调用是否真的新生成（推进）了刷新点；同周期重复刷新为 false */
  refreshed: z.boolean(),
  /** 本次写入/刷新的刷新点数量（0～5） */
  spawned: z.number().int().nonnegative(),
  dateKey: z.string().min(1),
  nextRefreshAt: z.number().int().nonnegative(),
  monsters: z.array(CapitalMonsterSchema),
});
export type CapitalMonsterRefreshResponse = z.infer<typeof CapitalMonsterRefreshResponseSchema>;

export const CapitalMonsterActionParamsSchema = z.object({
  id: MonsterIdSchema,
});
export type CapitalMonsterActionParams = z.infer<typeof CapitalMonsterActionParamsSchema>;

export const CapitalMonsterBattleResponseSchema = z.object({
  monster: CapitalMonsterSchema,
  won: z.boolean(),
  battleReport: BattleReportSchema,
  replayId: z.string().min(1),
  nextRefreshAt: z.number().int().nonnegative(),
});
export type CapitalMonsterBattleResponse = z.infer<typeof CapitalMonsterBattleResponseSchema>;

export const CapitalMonsterClearResponseSchema = z.object({
  monster: CapitalMonsterSchema,
  /** 同周期重复清剿为 true（幂等，不再发奖） */
  alreadyCleared: z.boolean(),
  rewards: RewardListSchema,
  nextRefreshAt: z.number().int().nonnegative(),
});
export type CapitalMonsterClearResponse = z.infer<typeof CapitalMonsterClearResponseSchema>;

/* ------------------------------- 好友主城 ------------------------------- */

export const CapitalFriendMonstersParamsSchema = z.object({
  friendId: FriendIdSchema,
});
export type CapitalFriendMonstersParams = z.infer<typeof CapitalFriendMonstersParamsSchema>;

export const CapitalFriendMonstersResponseSchema = z.object({
  friendId: z.string().min(1),
  friendName: z.string().min(1),
  dateKey: z.string().min(1),
  nextRefreshAt: z.number().int().nonnegative(),
  monsters: z.array(CapitalMonsterSchema),
  assistsToday: z.number().int().nonnegative(),
  dailyLimit: z.number().int().positive(),
  remainingAssists: z.number().int().nonnegative(),
});
export type CapitalFriendMonstersResponse = z.infer<typeof CapitalFriendMonstersResponseSchema>;

export const CapitalFriendMonsterAssistParamsSchema = z.object({
  friendId: FriendIdSchema,
  id: MonsterIdSchema,
});
export type CapitalFriendMonsterAssistParams = z.infer<typeof CapitalFriendMonsterAssistParamsSchema>;

export const CapitalFriendMonsterAssistResponseSchema = z.object({
  friendId: z.string().min(1),
  friendName: z.string().min(1),
  monster: CapitalMonsterSchema,
  won: z.boolean(),
  battleReport: BattleReportSchema,
  replayId: z.string().min(1),
  rewards: RewardListSchema,
  /** 当日协助击杀已达上限（前 5 次）：本次仍可击杀怪物，但不再发放奖励 */
  rewardBlocked: z.boolean(),
  /** 超限提示（原版文案 20186），未超限为 null */
  message: z.string().min(1).nullable(),
  assistsToday: z.number().int().nonnegative(),
  dailyLimit: z.number().int().positive(),
  remainingAssists: z.number().int().nonnegative(),
});
export type CapitalFriendMonsterAssistResponse = z.infer<typeof CapitalFriendMonsterAssistResponseSchema>;
