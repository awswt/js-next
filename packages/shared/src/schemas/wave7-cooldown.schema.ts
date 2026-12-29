import { z } from 'zod';

export const Wave7CooldownIdSchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
  z.literal(5),
  z.literal(6),
]);
export type Wave7CooldownId = z.infer<typeof Wave7CooldownIdSchema>;

export const Wave7CooldownItemSchema = z.object({
  cooldownId: Wave7CooldownIdSchema,
  name: z.string(),
  desc: z.string(),
  goldConsume: z.number().int().min(0),
  clearable: z.boolean(),
  inCd: z.boolean(),
  remainingSec: z.number().int().min(0),
  untilMs: z.number().int().min(0),
  failCount: z.number().int().min(0),
  clearGoldCost: z.number().int().min(0),
  failThreshold: z.number().int().min(0),
});
export type Wave7CooldownItem = z.infer<typeof Wave7CooldownItemSchema>;

export const Wave7CooldownListResponseSchema = z.object({
  now: z.number().int(),
  items: z.array(Wave7CooldownItemSchema),
});
export type Wave7CooldownListResponse = z.infer<typeof Wave7CooldownListResponseSchema>;

export const Wave7CooldownClearRequestSchema = z.object({
  cooldownId: Wave7CooldownIdSchema,
  requestId: z.string().min(8).max(64),
});
export type Wave7CooldownClearRequest = z.infer<typeof Wave7CooldownClearRequestSchema>;

export const Wave7CooldownClearResponseSchema = z.object({
  cleared: z.boolean(),
  cooldownId: Wave7CooldownIdSchema,
  goldConsume: z.number().int().min(0),
  inCd: z.boolean(),
  remainingSec: z.number().int().min(0),
  idempotent: z.boolean(),
});
export type Wave7CooldownClearResponse = z.infer<typeof Wave7CooldownClearResponseSchema>;
