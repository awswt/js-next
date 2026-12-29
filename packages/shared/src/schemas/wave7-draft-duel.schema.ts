/**
 * 62 校场夺帅（公平 Draft PvP）共享 Zod 契约。
 * ref: PHASE-7-TASK-LIST.md §六 T7-D1 §6（行 5994-6032）
 */
import { z } from 'zod';

export const DraftSessionStatusSchema = z.enum([
  'INVITED',
  'SELECT_ORDER',
  'PICK_HERO',
  'PICK_FORMATION',
  'SET_FORMATION',
  'FIGHT',
  'CANCELED',
]);
export type DraftSessionStatus = z.infer<typeof DraftSessionStatusSchema>;

export const DraftSideSchema = z.enum(['HOST', 'GUEST']);
export type DraftSide = z.infer<typeof DraftSideSchema>;

export const DraftPoolItemViewSchema = z.object({
  id: z.number().int().min(1).max(81),
  name: z.string().min(1),
  role: z.string(),
  level: z.number().int(),
  star: z.number().int(),
  power: z.number().int(),
  heroTemplateId: z.string(),
  pickedBy: z.enum(['NONE', 'HOST', 'GUEST']),
});
export type DraftPoolItemView = z.infer<typeof DraftPoolItemViewSchema>;

export const DraftPlacementItemSchema = z.object({
  presetGeneralId: z.number().int().min(1).max(81),
  slot: z.number().int().min(0).max(8),
});
export type DraftPlacementItem = z.infer<typeof DraftPlacementItemSchema>;

export const DraftSessionViewSchema = z.object({
  id: z.string().min(1),
  status: DraftSessionStatusSchema,
  version: z.number().int(),
  now: z.number().int(),
  stageDeadlineMs: z.number().int(),
  remainingSec: z.number().int().min(0),
  mySide: DraftSideSchema,
  opponentName: z.string(),
  myName: z.string(),
  hostName: z.string(),
  guestName: z.string(),
  minLvl: z.number().int(),
  isMyTurn: z.boolean(),
  turnSide: z.enum(['HOST', 'GUEST', '']).default(''),
  pickStep: z.number().int(),
  pickingNum: z.number().int().min(0),
  firstSide: z.enum(['HOST', 'GUEST', '']),
  myOrderWish: z.number().int(),
  opponentOrderWishSubmitted: z.boolean(),
  diceHost: z.number().int(),
  diceGuest: z.number().int(),
  myPicks: z.array(z.number().int()),
  opponentPicks: z.array(z.number().int()),
  myFormationId: z.string(),
  opponentFormationId: z.string(),
  opponentFormationSubmitted: z.boolean(),
  myPlacement: z.array(DraftPlacementItemSchema),
  opponentPlacementSubmitted: z.boolean(),
  winnerSide: z.string(),
  iWon: z.boolean(),
  myReplayId: z.string(),
  resultBanner: z.string(),
  cancelReason: z.string(),
  pool: z.array(DraftPoolItemViewSchema).length(81),
});
export type DraftSessionView = z.infer<typeof DraftSessionViewSchema>;

export const DraftInviteResultSchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
  z.literal(6),
  z.literal(7),
  z.literal(8),
]);
export type DraftInviteResult = z.infer<typeof DraftInviteResultSchema>;

export const DraftInviteResponseSchema = z.object({
  result: DraftInviteResultSchema,
  minLvl: z.number().int(),
  duelId: z.string().nullable(),
  message: z.string(),
  session: DraftSessionViewSchema.nullable(),
});
export type DraftInviteResponse = z.infer<typeof DraftInviteResponseSchema>;

export const DraftInviteRequestSchema = z
  .object({
    requestId: z.string().min(8).max(64),
    name: z.string().min(1).max(40).optional(),
    targetPlayerId: z.string().min(1).max(96).optional(),
  })
  .refine((v) => Boolean(v.name?.trim()) || Boolean(v.targetPlayerId), {
    message: '请输入对方昵称或玩家ID',
  });
export type DraftInviteRequest = z.infer<typeof DraftInviteRequestSchema>;

export const DraftSimpleActionRequestSchema = z.object({
  requestId: z.string().min(8).max(64),
  expectedVersion: z.number().int().optional(),
});
export type DraftSimpleActionRequest = z.infer<typeof DraftSimpleActionRequestSchema>;

export const DraftOrderRequestSchema = z.object({
  requestId: z.string().min(8).max(64),
  order: z.union([z.literal(1), z.literal(2)]),
  expectedVersion: z.number().int().optional(),
});
export type DraftOrderRequest = z.infer<typeof DraftOrderRequestSchema>;

export const DraftPickHeroRequestSchema = z.object({
  requestId: z.string().min(8).max(64),
  pickIndex: z.number().int().min(1).max(81),
  expectedVersion: z.number().int().optional(),
});
export type DraftPickHeroRequest = z.infer<typeof DraftPickHeroRequestSchema>;

export const DraftPickFormationRequestSchema = z.object({
  requestId: z.string().min(8).max(64),
  formationId: z.enum(['1', '2', '3', '4', '5', '6', '7', '8']),
  expectedVersion: z.number().int().optional(),
});
export type DraftPickFormationRequest = z.infer<typeof DraftPickFormationRequestSchema>;

export const DraftPlaceRequestSchema = z.object({
  requestId: z.string().min(8).max(64),
  assignments: z.array(DraftPlacementItemSchema).length(3),
  expectedVersion: z.number().int().optional(),
});
export type DraftPlaceRequest = z.infer<typeof DraftPlaceRequestSchema>;

export const DraftSessionResponseSchema = z.object({
  session: DraftSessionViewSchema,
});
export type DraftSessionResponse = z.infer<typeof DraftSessionResponseSchema>;

export const DraftCurrentResponseSchema = z.object({
  active: DraftSessionViewSchema.nullable(),
  lastFinished: DraftSessionViewSchema.nullable(),
});
export type DraftCurrentResponse = z.infer<typeof DraftCurrentResponseSchema>;

export const DraftPoolResponseSchema = z.object({
  pool: z.array(DraftPoolItemViewSchema).length(81),
});
export type DraftPoolResponse = z.infer<typeof DraftPoolResponseSchema>;
