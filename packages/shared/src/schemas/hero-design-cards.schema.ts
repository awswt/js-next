/**
 * 395 武将定妆设计卡与音频档案单一事实源 Zod Schema（Phase 0 · T-01）。
 *
 * 依据：
 * - art/ART_REMEDIATION_HANDOFF.md §3 Phase 0
 * - art/art-bible.md §4.1 / §4.3
 * - art/sound-bible.md §4.3
 */
import { z } from 'zod';
import { FACTIONS, QUALITIES } from '../types/enums.js';

export const GENDER_PROFILES = ['FEMALE', 'MALE'] as const;
export type GenderProfile = (typeof GENDER_PROFILES)[number];

export const WEAPON_FAMILIES = [
  'blade',
  'spear',
  'halberd',
  'bow',
  'fan',
  'dance',
  'twin',
  'decree',
] as const;
export type WeaponFamily = (typeof WEAPON_FAMILIES)[number];

export const FACE_MAPPING_STATUSES = [
  'confirmed',
  'inferred-rejected',
  'generic-assigned',
  'unmapped',
] as const;
export type FaceMappingStatus = (typeof FACE_MAPPING_STATUSES)[number];

export const VIEW_TAGS = [
  'SIDE_PROFILE',
  'FRONT_3Q_LOW',
  'HIGH_3Q',
  'BACK_GLANCE',
  'LOW_WIDE_DYNAMIC',
  'FRONTAL_SYMMETRIC',
] as const;
export type ViewTag = (typeof VIEW_TAGS)[number];

export const POSTURE_TAGS = [
  'UPRIGHT_COMMAND',
  'LUNGE_READY',
  'TWIST_S_CURVE',
  'ARCHED_BOW',
  'FAN_HALF_COVER',
  'ARMS_CROSS_COOL',
  'ELEVATED_STEP',
  'THRONE_LEAN',
  'FLOATING_SPELL',
] as const;
export type PostureTag = (typeof POSTURE_TAGS)[number];

export const MOOD_TAGS = [
  'COMMANDING',
  'FIERCE',
  'CONFIDENT_SMILE',
  'ALOOF',
  'PLAYFUL',
  'SERENE',
  'TRAGIC',
  'WILD',
] as const;
export type MoodTag = (typeof MOOD_TAGS)[number];

export const PERSONA_PALETTES = [
  'F_VALIANT',
  'F_ALLURING',
  'F_SERENE',
  'M_VALIANT',
  'M_HEAVY',
  'ARCANE',
] as const;
export type PersonaPalette = (typeof PERSONA_PALETTES)[number];

export const FORBIDDEN_DUPLICATE_FACE_IDS = new Set(['face0', 'face2213', 'face52']);
export const CANONICAL_DUPLICATE_FACE_IDS = new Set(['face2002', 'face2043', 'face254']);

export const HeroAnimationNotesSchema = z.object({
  idle: z.string().min(1),
  attack: z.string().min(1),
  ultimate: z.string().min(1),
  hit: z.string().min(1),
  die: z.string().min(1),
});
export type HeroAnimationNotes = z.infer<typeof HeroAnimationNotesSchema>;

export const HeroAudioProfileSchema = z.object({
  personaPalette: z.enum(PERSONA_PALETTES),
  motifId: z.string().min(1),
  cutinStingId: z.string().min(1).nullable(),
  ultimateBurstId: z.string().min(1),
  voiceHint: z.string().min(1).nullable(),
});
export type HeroAudioProfile = z.infer<typeof HeroAudioProfileSchema>;

export const HeroDesignCardSchema = z
  .object({
    heroId: z.string().regex(/^hero_[a-z0-9_]+$/, 'heroId 必须匹配 ^hero_[a-z0-9_]+$'),
    name: z.string().min(1).max(32),
    quality: z.enum(QUALITIES),
    genderProfile: z.enum(GENDER_PROFILES),
    weaponFamily: z.enum(WEAPON_FAMILIES),
    faction: z.enum(FACTIONS),
    productionPriority: z.number().int().positive(),
    faceId: z.string().regex(/^face\d+$/).nullable(),
    faceMappingStatus: z.enum(FACE_MAPPING_STATUSES),
    referencePngs: z.array(z.string().min(1)),
    viewTag: z.enum(VIEW_TAGS),
    postureTag: z.enum(POSTURE_TAGS),
    moodTag: z.enum(MOOD_TAGS),
    weaponHand: z.string().min(1),
    silhouetteHook: z.string().min(1),
    hosiery: z.string().min(1).nullable(),
    footwear: z.string().min(1).nullable(),
    cutinView: z.string().min(1).nullable(),
    stageCamera: z.string().min(1),
    animationNotes: HeroAnimationNotesSchema,
    audioProfile: HeroAudioProfileSchema,
  })
  .superRefine((card, ctx) => {
    if (card.genderProfile === 'FEMALE') {
      if (!card.hosiery) {
        ctx.addIssue({
          code: 'custom',
          path: ['hosiery'],
          message: 'FEMALE 武将必须填写非空 hosiery（丝袜款式/纹理/色彩）',
        });
      }
      if (!card.footwear) {
        ctx.addIssue({
          code: 'custom',
          path: ['footwear'],
          message: 'FEMALE 武将必须填写非空 footwear（高跟款式/跟型/材质）',
        });
      }
      if (
        card.audioProfile.personaPalette !== 'F_VALIANT' &&
        card.audioProfile.personaPalette !== 'F_ALLURING' &&
        card.audioProfile.personaPalette !== 'F_SERENE'
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['audioProfile', 'personaPalette'],
          message: 'FEMALE 武将必须使用女性音色标签（F_VALIANT / F_ALLURING / F_SERENE）',
        });
      }
    } else {
      if (card.hosiery !== null) {
        ctx.addIssue({
          code: 'custom',
          path: ['hosiery'],
          message: 'MALE 武将 hosiery 必须为 null',
        });
      }
      if (card.footwear !== null) {
        ctx.addIssue({
          code: 'custom',
          path: ['footwear'],
          message: 'MALE 武将 footwear 必须为 null',
        });
      }
    }

    if (card.quality === 'RED' || card.quality === 'GOD') {
      if (!card.cutinView) {
        ctx.addIssue({
          code: 'custom',
          path: ['cutinView'],
          message: 'RED/GOD 武将必须填写非空 cutinView',
        });
      }
      if (!card.audioProfile.cutinStingId) {
        ctx.addIssue({
          code: 'custom',
          path: ['audioProfile', 'cutinStingId'],
          message: 'RED/GOD 武将必须填写非空 audioProfile.cutinStingId',
        });
      }
    } else if (card.quality === 'BLUE' || card.quality === 'PURPLE') {
      if (card.cutinView !== null) {
        ctx.addIssue({
          code: 'custom',
          path: ['cutinView'],
          message: 'BLUE/PURPLE 武将 cutinView 必须为 null',
        });
      }
      if (card.audioProfile.cutinStingId !== null) {
        ctx.addIssue({
          code: 'custom',
          path: ['audioProfile', 'cutinStingId'],
          message: 'BLUE/PURPLE 武将 audioProfile.cutinStingId 必须为 null',
        });
      }
    }

    if (card.viewTag === 'FRONTAL_SYMMETRIC') {
      if (card.quality !== 'GOD' && card.quality !== 'RED') {
        ctx.addIssue({
          code: 'custom',
          path: ['viewTag'],
          message: 'FRONTAL_SYMMETRIC 仅限 GOD/RED 威严武将使用',
        });
      }
      if (card.moodTag !== 'COMMANDING') {
        ctx.addIssue({
          code: 'custom',
          path: ['moodTag'],
          message: 'FRONTAL_SYMMETRIC 须搭配 COMMANDING 神态',
        });
      }
    }

    if (card.faceId && FORBIDDEN_DUPLICATE_FACE_IDS.has(card.faceId)) {
      ctx.addIssue({
        code: 'custom',
        path: ['faceId'],
        message: `禁止分配重复头像副本 ${card.faceId}`,
      });
    }

    if (
      (card.faceMappingStatus === 'confirmed' || card.faceMappingStatus === 'generic-assigned') &&
      !card.faceId
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['faceId'],
        message: `faceMappingStatus=${card.faceMappingStatus} 时 faceId 不能为空`,
      });
    }
    if (
      (card.faceMappingStatus === 'inferred-rejected' || card.faceMappingStatus === 'unmapped') &&
      card.faceId !== null
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['faceId'],
        message: `faceMappingStatus=${card.faceMappingStatus} 时 faceId 必须为 null`,
      });
    }
  });
export type HeroDesignCard = z.infer<typeof HeroDesignCardSchema>;

export const HeroDesignCardsFileSchema = z
  .array(HeroDesignCardSchema)
  .min(1)
  .superRefine((cards, ctx) => {
    const seenHeroIds = new Set<string>();
    const seenPriorities = new Set<number>();
    const seenCanonicalDupFaces = new Set<string>();
    const seenGroupMotifs = new Set<string>();
    const seenGlobalEliteMotifs = new Set<string>();
    const lastTripleByGroup = new Map<string, [ViewTag, PostureTag, MoodTag]>();
    const symmetricPages = new Set<number>();

    cards.forEach((card, idx) => {
      if (seenHeroIds.has(card.heroId)) {
        ctx.addIssue({
          code: 'custom',
          path: [idx, 'heroId'],
          message: `重复的 heroId: ${card.heroId}`,
        });
      }
      seenHeroIds.add(card.heroId);

      if (seenPriorities.has(card.productionPriority)) {
        ctx.addIssue({
          code: 'custom',
          path: [idx, 'productionPriority'],
          message: `重复的 productionPriority: ${card.productionPriority}`,
        });
      }
      seenPriorities.add(card.productionPriority);

      if (card.faceId && CANONICAL_DUPLICATE_FACE_IDS.has(card.faceId)) {
        if (seenCanonicalDupFaces.has(card.faceId)) {
          ctx.addIssue({
            code: 'custom',
            path: [idx, 'faceId'],
            message: `重复头像组代表 ${card.faceId} 最多只能分配 1 次`,
          });
        }
        seenCanonicalDupFaces.add(card.faceId);
      }

      const groupKey = `${card.quality}:${card.weaponFamily}`;
      const motifGroupKey = `${groupKey}:${card.audioProfile.motifId}`;
      if (seenGroupMotifs.has(motifGroupKey)) {
        ctx.addIssue({
          code: 'custom',
          path: [idx, 'audioProfile', 'motifId'],
          message: `同品阶同武器家族内 motifId 重复: ${card.audioProfile.motifId}`,
        });
      }
      seenGroupMotifs.add(motifGroupKey);

      if (card.quality === 'RED' || card.quality === 'GOD' || card.genderProfile === 'FEMALE') {
        if (seenGlobalEliteMotifs.has(card.audioProfile.motifId)) {
          ctx.addIssue({
            code: 'custom',
            path: [idx, 'audioProfile', 'motifId'],
            message: `RED/GOD 及女将 motifId 必须全局唯一: ${card.audioProfile.motifId}`,
          });
        }
        seenGlobalEliteMotifs.add(card.audioProfile.motifId);
      }

      const curTriple: [ViewTag, PostureTag, MoodTag] = [
        card.viewTag,
        card.postureTag,
        card.moodTag,
      ];
      const prevTriple = lastTripleByGroup.get(groupKey);
      if (prevTriple) {
        const diff =
          (prevTriple[0] !== curTriple[0] ? 1 : 0) +
          (prevTriple[1] !== curTriple[1] ? 1 : 0) +
          (prevTriple[2] !== curTriple[2] ? 1 : 0);
        if (diff < 2) {
          ctx.addIssue({
            code: 'custom',
            path: [idx, 'viewTag'],
            message: `同 (${card.quality}, ${card.weaponFamily}) 相邻武将三元组差异不足 2 项: ${card.heroId}`,
          });
        }
      }
      lastTripleByGroup.set(groupKey, curTriple);

      if (card.viewTag === 'FRONTAL_SYMMETRIC') {
        const page = Math.floor(idx / 12);
        if (symmetricPages.has(page)) {
          ctx.addIssue({
            code: 'custom',
            path: [idx, 'viewTag'],
            message: `第 ${page + 1} 页（12 将/页）出现超过 1 个 FRONTAL_SYMMETRIC`,
          });
        }
        symmetricPages.add(page);
      }
    });
  });
export type HeroDesignCardsFile = z.infer<typeof HeroDesignCardsFileSchema>;
