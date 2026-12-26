/**
 * 实时在线 PK（WebSocket 房间）共享契约。
 * 盲选调阵：双方在倒计时内各自提交阵容，彼此不可见；双方就绪或倒计时结束才统一揭示并权威结算。
 */
import { z } from 'zod';
import { BattleReportSchema } from '../battle/types.js';
import { RewardSchema } from './tables.schema.js';

export const PVP_PHASE = ['DRAFT', 'READY', 'SETTLED', 'CLOSED'] as const;
export const PvpPhaseSchema = z.enum(PVP_PHASE);
export type PvpPhase = z.infer<typeof PvpPhaseSchema>;

export const PVP_MODES = ['RANDOM', 'FRIEND'] as const;
export const PvpModeSchema = z.enum(PVP_MODES);
export type PvpMode = z.infer<typeof PvpModeSchema>;

export const PVP_DRAFT_SECONDS = 30;

export const PvpDraftSlotSchema = z.object({
  /** 4×4 阵型 8 个有效站位索引 0..7（与 formation_templates.locations 下标同源） */
  slot: z.number().int().min(0).max(7),
  heroId: z.string().min(1).max(96),
});
export type PvpDraftSlot = z.infer<typeof PvpDraftSlotSchema>;

export const PvpDraftSchema = z.array(PvpDraftSlotSchema).max(8);
export type PvpDraft = z.infer<typeof PvpDraftSchema>;

export const PvpRoomPlayerSchema = z.object({
  playerId: z.string().min(1),
  name: z.string().min(1),
  level: z.number().int().min(1),
  combatPower: z.number().int().min(0),
  submitted: z.boolean(),
});
export type PvpRoomPlayer = z.infer<typeof PvpRoomPlayerSchema>;

export const PvpRoomViewSchema = z.object({
  roomId: z.string().min(1),
  code: z.string().min(1),
  mode: PvpModeSchema,
  phase: PvpPhaseSchema,
  hostId: z.string().min(1),
  deadlineAt: z.number().int().nonnegative().nullable(),
  serverTime: z.number().int().nonnegative(),
  players: z.array(PvpRoomPlayerSchema).max(2),
});
export type PvpRoomView = z.infer<typeof PvpRoomViewSchema>;

export const PvpMatchOpponentSchema = z.object({
  playerId: z.string().min(1),
  name: z.string().min(1),
  level: z.number().int().min(1),
  combatPower: z.number().int().nonnegative(),
  formation: PvpDraftSchema,
});
export type PvpMatchOpponent = z.infer<typeof PvpMatchOpponentSchema>;

export const PvpMatchResultSchema = z.object({
  roomId: z.string().min(1),
  seed: z.number().int().min(0).max(0xffffffff),
  won: z.boolean(),
  battleReport: BattleReportSchema,
  rewards: z.array(RewardSchema),
  myFormation: PvpDraftSchema,
  opponent: PvpMatchOpponentSchema,
});
export type PvpMatchResult = z.infer<typeof PvpMatchResultSchema>;
