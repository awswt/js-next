import { z } from 'zod';

export const MeditationStateResponseSchema = z.object({
  now: z.number().int(),
  active: z.boolean(),
  meditationStartMs: z.number().int().min(0),
  effectiveSec: z.number().int().min(0),
  cappedSec: z.number().int().min(0),
  isCapped: z.boolean(),
  minutesCompleted: z.number().int().min(0),
  perMinuteExp: z.number().int().min(0),
  claimableExp: z.number().int().min(0),
  bubbleReady: z.boolean(),
  idleAutoStartSec: z.number().int().min(1),
  bubbleShowAfterSec: z.number().int().min(1),
});
export type MeditationStateResponse = z.infer<typeof MeditationStateResponseSchema>;

export const MeditationClaimResponseSchema = z.object({
  exp: z.number().int().min(0),
  meditationStartMs: z.literal(0),
  playerLevel: z.number().int().min(1),
  playerExp: z.number().int().min(0),
});
export type MeditationClaimResponse = z.infer<typeof MeditationClaimResponseSchema>;
