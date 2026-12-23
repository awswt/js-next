/**
 * P9.7 WP21 shared contracts for the two original character-creation tables
 * (`create_namess` / `create_eventss`) and player naming APIs.
 */
import { z } from 'zod';
import { PlayerNameSchema } from './api.schema.js';

const PosInt = z.number().int().positive();
const NonNegInt = z.number().int().nonnegative();
const Rate = z.number().int().min(0).max(100);
const Timestamp = z.number().int().nonnegative();

const row = <T extends z.ZodRawShape>(shape: T) => z.object(shape).passthrough();

export const P97_RANDOM_NAME_DEFAULT_COUNT = 5;
export const P97_RANDOM_NAME_MAX_COUNT = 20;

export const P97CreateNameRowSchema = row({
  id: PosInt,
  cname: z.string().trim().min(1).max(24),
});
export type P97CreateNameRow = z.infer<typeof P97CreateNameRowSchema>;

export const P97CreateEventRowSchema = row({
  id: PosInt,
  cevent: z.string().min(1).max(240),
  rate: Rate,
});
export type P97CreateEventRow = z.infer<typeof P97CreateEventRowSchema>;

export const P97CreationConfigSchema = z
  .object({
    schemaVersion: z.literal(1),
    meta: z.object({
      source: z.string().min(1),
      tableCounts: z.object({
        create_namess: z.literal(319),
        create_eventss: z.literal(34),
      }),
      rowTotal: z.literal(353),
      missing: z.array(
        z.object({ table: z.string().min(1), reason: z.string().min(1) }).passthrough(),
      ),
    }),
    tables: z.object({
      create_namess: z.array(P97CreateNameRowSchema).length(319),
      create_eventss: z.array(P97CreateEventRowSchema).length(34),
    }),
  })
  .passthrough();
export type P97CreationConfig = z.infer<typeof P97CreationConfigSchema>;

export const P97RandomNamesQuerySchema = z
  .object({
    count: z.coerce
      .number()
      .int()
      .min(1)
      .max(P97_RANDOM_NAME_MAX_COUNT)
      .default(P97_RANDOM_NAME_DEFAULT_COUNT),
  })
  .strict();
export type P97RandomNamesQuery = z.infer<typeof P97RandomNamesQuerySchema>;

export const P97RandomNamesResponseSchema = z
  .object({
    names: z.array(z.string().min(1).max(24)).min(1).max(P97_RANDOM_NAME_MAX_COUNT),
    total: z.literal(319),
    source: z.literal('create_namess'),
  })
  .strict();
export type P97RandomNamesResponse = z.infer<typeof P97RandomNamesResponseSchema>;

export const P97PlayerRenameRequestSchema = z
  .object({
    name: PlayerNameSchema.transform((value) => value.trim()).pipe(z.string().min(1).max(24)),
  })
  .strict();
export type P97PlayerRenameRequest = z.infer<typeof P97PlayerRenameRequestSchema>;

export const P97PlayerRenameResponseSchema = z
  .object({
    previousName: z.string().min(1).max(24),
    name: z.string().min(1).max(24),
    updatedAt: Timestamp,
  })
  .strict();
export type P97PlayerRenameResponse = z.infer<typeof P97PlayerRenameResponseSchema>;

export const P97CreationAnnouncementSegmentSchema = z
  .object({
    text: z.string().min(1),
    color: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .nullable(),
  })
  .strict();
export type P97CreationAnnouncementSegment = z.infer<
  typeof P97CreationAnnouncementSegmentSchema
>;

export const P97CreationAnnouncementSchema = z
  .object({
    eventId: PosInt,
    rate: Rate,
    text: z.string().min(1),
    segments: z.array(P97CreationAnnouncementSegmentSchema).min(1),
  })
  .strict();
export type P97CreationAnnouncement = z.infer<typeof P97CreationAnnouncementSchema>;

export const P97CreationWelcomeResponseSchema = z
  .object({
    playerId: z.string().min(1),
    playerName: z.string().min(1),
    dateKey: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    source: z.literal('create_eventss'),
    loadedEventCount: z.literal(34),
    announcements: z.array(P97CreationAnnouncementSchema).min(1).max(34),
    /** 未映射的原创色标/模板保持原样可追踪，不向玩家输出 HTML。 */
    rawTemplates: z.record(z.string(), z.string()).default({}),
  })
  .strict();
export type P97CreationWelcomeResponse = z.infer<typeof P97CreationWelcomeResponseSchema>;

/** Parsed `#c=rrggbb` fragment used by the creation broadcast renderer. */
export interface P97ColoredTextFragment {
  readonly text: string;
  readonly color: string | null;
}
