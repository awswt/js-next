/**
 * 武将视觉资产运行契约（美术工坊 → 游戏客户端）。
 *
 * 设计目标：
 * - 美术工坊只负责离线生产资产并导出「运行包（runtime-bundle）」；
 * - 游戏侧唯一导入器校验运行包，合并生成客户端索引；
 * - 任何 Live2D / 3D / 动作片段缺失时，索引中对应字段直接缺省，客户端按表现层策略降级，
 *   绝不影响战斗结算与基础玩法。
 *
 * 本文件保持纯 TypeScript + Zod（零 fs / node / 浏览器依赖）。
 */
import { z } from 'zod';

export const HERO_VISUAL_INDEX_SCHEMA_VERSION = 1 as const;
export const HERO_RUNTIME_BUNDLE_SCHEMA_VERSION = 1 as const;
export const HERO_RUNTIME_BUNDLE_SCHEMA_VERSIONS = [1, 2] as const;

/** 战斗与展示层约定的逻辑动作名（与具体 GLB 动画 clip 名解耦）。 */
export const HERO_3D_ACTION_NAMES = ['idle', 'showcase_idle', 'attack', 'hit', 'ultimate', 'die'] as const;
export type Hero3DActionName = (typeof HERO_3D_ACTION_NAMES)[number];

/** Live2D 绑定支持的运行格式；具体渲染器由客户端适配层按需注入，可缺席。 */
export const HERO_LIVE2D_RUNTIMES = ['cubism4', 'layer-rig-v1', 'webgl-rig-v2'] as const;
export type HeroLive2DRuntime = (typeof HERO_LIVE2D_RUNTIMES)[number];

/** 运行包导出状态；导入器默认只接收 approved。 */
export const HERO_RUNTIME_BUNDLE_STATUSES = ['draft', 'approved', 'rejected'] as const;
export type HeroRuntimeBundleStatus = (typeof HERO_RUNTIME_BUNDLE_STATUSES)[number];

/** 运行包内文件角色（决定导入器投放到 public 的目标目录）。 */
export const HERO_RUNTIME_BUNDLE_FILE_ROLES = [
  'portrait2dTier1',
  'portrait2dTier2',
  'portrait2dTier3',
  'avatar2d',
  'cutin2d',
  'live2d',
  'model3d',
] as const;
export type HeroRuntimeBundleFileRole = (typeof HERO_RUNTIME_BUNDLE_FILE_ROLES)[number];

const HeroIdSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/, 'templateId 仅允许字母、数字、下划线与连字符');

/** 运行包内相对路径：禁止绝对路径、盘符、反斜杠、空段、`.` 与 `..`。 */
export function isSafeHeroArtifactRelativePath(value: string): boolean {
  if (!value || value.length > 320) return false;
  if (value.startsWith('/') || value.includes('\\') || /^[A-Za-z]:/.test(value)) return false;
  const segments = value.split('/');
  return segments.every((segment) => segment.length > 0 && segment !== '.' && segment !== '..');
}

export function isSafeHeroArtifactPublicUrl(value: string): boolean {
  if (!value || value.length > 400) return false;
  if (!value.startsWith('/') || value.startsWith('//')) return false;
  if (value.includes('\\') || value.includes('?') || value.includes('#')) return false;
  return value
    .slice(1)
    .split('/')
    .every((segment) => segment.length > 0 && segment !== '.' && segment !== '..');
}

const SafeRelativePathSchema = z
  .string()
  .min(1)
  .max(320)
  .refine(isSafeHeroArtifactRelativePath, '必须是包内安全相对路径（禁止绝对路径与 ..）');
const PublicAssetUrlSchema = z
  .string()
  .min(1)
  .max(400)
  .refine(isSafeHeroArtifactPublicUrl, '必须是站内绝对资源 URL（以 / 开头且不含 ..）');
const Sha256HexSchema = z.string().regex(/^[a-f0-9]{64}$/, 'sha256 必须为 64 位小写十六进制');

export const HeroVisualFitSchema = z
  .object({
    scale: z.number().finite().positive().max(100).optional(),
    offsetX: z.number().finite().min(-100).max(100).optional(),
    offsetY: z.number().finite().min(-100).max(100).optional(),
  })
  .strict();
export type HeroVisualFit = z.infer<typeof HeroVisualFitSchema>;

export const Hero3DActionBindingSchema = z
  .object({
    clip: z.string().min(1).max(128),
    loop: z.boolean().optional(),
  })
  .strict();
export type Hero3DActionBinding = z.infer<typeof Hero3DActionBindingSchema>;

export const Hero3DActionsSchema = z
  .object({
    idle: Hero3DActionBindingSchema.optional(),
    showcase_idle: Hero3DActionBindingSchema.optional(),
    attack: Hero3DActionBindingSchema.optional(),
    hit: Hero3DActionBindingSchema.optional(),
    ultimate: Hero3DActionBindingSchema.optional(),
    die: Hero3DActionBindingSchema.optional(),
  })
  .strict();
export type Hero3DActions = z.infer<typeof Hero3DActionsSchema>;

/* ------------------------------- 运行包（工坊导出） ------------------------------- */

export const HeroLive2DBundleBindingSchema = z
  .object({
    runtime: z.enum(HERO_LIVE2D_RUNTIMES),
    entry: SafeRelativePathSchema,
    fit: HeroVisualFitSchema.optional(),
  })
  .strict();
export type HeroLive2DBundleBinding = z.infer<typeof HeroLive2DBundleBindingSchema>;

export const Hero3DBundleBindingSchema = z
  .object({
    entry: SafeRelativePathSchema,
    actions: Hero3DActionsSchema.optional(),
    fit: HeroVisualFitSchema.optional(),
  })
  .strict();
export type Hero3DBundleBinding = z.infer<typeof Hero3DBundleBindingSchema>;

export const HeroRuntimeBundleVariantsSchema = z
  .object({
    live2d: HeroLive2DBundleBindingSchema.optional(),
    model3d: Hero3DBundleBindingSchema.optional(),
  })
  .strict();
export type HeroRuntimeBundleVariants = z.infer<typeof HeroRuntimeBundleVariantsSchema>;

export const HeroRuntimeBundleFileSchema = z
  .object({
    role: z.enum(HERO_RUNTIME_BUNDLE_FILE_ROLES),
    path: SafeRelativePathSchema,
    sha256: Sha256HexSchema,
    bytes: z.number().int().nonnegative(),
  })
  .strict();
export type HeroRuntimeBundleFile = z.infer<typeof HeroRuntimeBundleFileSchema>;

export const HeroBundleKindApprovalSchema = z
  .object({
    revision: z.string().min(1).max(128),
    reviewer: z.string().min(1).max(128),
    decidedAt: z.string().min(1).max(64),
    artifactDigest: z.string().min(1).max(128).optional(),
    qcReport: z.unknown().nullable().optional(),
    waiver: z.unknown().nullable().optional(),
  })
  .passthrough();

export const HeroBundleApprovalsSchema = z
  .object({
    portrait2d: HeroBundleKindApprovalSchema.optional(),
    live2d: HeroBundleKindApprovalSchema.optional(),
    model3d: HeroBundleKindApprovalSchema.optional(),
  })
  .strict();

export const HeroBundleQcSummarySchema = z.record(z.string(), z.unknown());

export const HeroRuntimeBundleManifestSchema = z
  .object({
    schemaVersion: z.union([z.literal(1), z.literal(2)]),
    templateId: HeroIdSchema,
    revision: z.string().min(1).max(128),
    status: z.enum(HERO_RUNTIME_BUNDLE_STATUSES),
    generatedAt: z.string().min(1).max(64),
    variants: HeroRuntimeBundleVariantsSchema,
    files: z.array(HeroRuntimeBundleFileSchema).min(1),
    approvals: HeroBundleApprovalsSchema.optional(),
    qcSummary: HeroBundleQcSummarySchema.optional(),
  })
  .strict()
  .superRefine((manifest, ctx) => {
    const byPath = new Map(manifest.files.map((file) => [file.path, file]));
    if (byPath.size !== manifest.files.length) {
      ctx.addIssue({ code: 'custom', message: 'files 中存在重复 path', path: ['files'] });
    }
    const live2d = manifest.variants.live2d;
    if (live2d) {
      const file = byPath.get(live2d.entry);
      if (!file || file.role !== 'live2d') {
        ctx.addIssue({
          code: 'custom',
          message: 'variants.live2d.entry 必须指向 files 中 role=live2d 的文件',
          path: ['variants', 'live2d', 'entry'],
        });
      }
    }
    const model3d = manifest.variants.model3d;
    if (model3d) {
      const file = byPath.get(model3d.entry);
      if (!file || file.role !== 'model3d') {
        ctx.addIssue({
          code: 'custom',
          message: 'variants.model3d.entry 必须指向 files 中 role=model3d 的文件',
          path: ['variants', 'model3d', 'entry'],
        });
      }
    }
  });
export type HeroRuntimeBundleManifest = z.infer<typeof HeroRuntimeBundleManifestSchema>;

/* ------------------------------- 客户端索引（导入器生成） ------------------------------- */

/** 客户端直接消费的站内 URL 绑定（由导入器从运行包映射生成）。 */
export const HeroLive2DBindingSchema = z
  .object({
    runtime: z.enum(HERO_LIVE2D_RUNTIMES),
    entry: PublicAssetUrlSchema,
    fit: HeroVisualFitSchema.optional(),
  })
  .strict();
export type HeroLive2DBinding = z.infer<typeof HeroLive2DBindingSchema>;

export const Hero3DBindingSchema = z
  .object({
    entry: PublicAssetUrlSchema,
    actions: Hero3DActionsSchema.optional(),
    fit: HeroVisualFitSchema.optional(),
  })
  .strict();
export type Hero3DBinding = z.infer<typeof Hero3DBindingSchema>;

export const Hero2DBindingSchema = z
  .object({
    tier1: PublicAssetUrlSchema.optional(),
    tier2: PublicAssetUrlSchema.optional(),
    tier3: PublicAssetUrlSchema.optional(),
    avatar: PublicAssetUrlSchema.optional(),
    cutin: PublicAssetUrlSchema.optional(),
  })
  .strict();
export type Hero2DBinding = z.infer<typeof Hero2DBindingSchema>;

export const HERO_VISUAL_ENTRY_SOURCES = ['runtime-bundle', 'legacy-scan'] as const;
export type HeroVisualEntrySource = (typeof HERO_VISUAL_ENTRY_SOURCES)[number];

export const HeroVisualEntrySchema = z
  .object({
    revision: z.string().min(1).max(128),
    source: z.enum(HERO_VISUAL_ENTRY_SOURCES),
    portrait2d: Hero2DBindingSchema.optional(),
    live2d: HeroLive2DBindingSchema.optional(),
    model3d: Hero3DBindingSchema.optional(),
  })
  .strict();
export type HeroVisualEntry = z.infer<typeof HeroVisualEntrySchema>;

export const HeroVisualIndexSchema = z
  .object({
    schemaVersion: z.literal(HERO_VISUAL_INDEX_SCHEMA_VERSION),
    generatedAt: z.string().min(1).max(64),
    heroes: z.record(HeroIdSchema, HeroVisualEntrySchema),
  })
  .strict();
export type HeroVisualIndex = z.infer<typeof HeroVisualIndexSchema>;

/* ------------------------------- 表现层选型策略（data/tables 外部配置） ------------------------------- */

/** stage=养成主舞台；roster=名册卡片；battle=战斗内嵌表现；portrait=通用立绘位；model=3D/动态形象品鉴页 */
export const HERO_VISUAL_SURFACES = ['stage', 'roster', 'battle', 'portrait', 'model'] as const;
export type HeroVisualSurface = (typeof HERO_VISUAL_SURFACES)[number];

export const HERO_VISUAL_KINDS = ['live2d', 'model3d', 'portrait2d'] as const;
export type HeroVisualKind = (typeof HERO_VISUAL_KINDS)[number];

/** 每个表现层按顺序尝试的资产形态；前一种缺失或运行器不可用时自动尝试下一种。 */
export const HeroVisualPrioritySchema = z.array(z.enum(HERO_VISUAL_KINDS)).min(1).max(HERO_VISUAL_KINDS.length);
export const HeroVisualPolicySchema = z
  .object({
    schemaVersion: z.literal(1),
    surfaces: z
      .object({
        stage: HeroVisualPrioritySchema,
        roster: HeroVisualPrioritySchema,
        battle: HeroVisualPrioritySchema,
        portrait: HeroVisualPrioritySchema,
        model: HeroVisualPrioritySchema,
      })
      .strict()
      .superRefine((surfaces, ctx) => {
        for (const key of HERO_VISUAL_SURFACES) {
          if (new Set(surfaces[key]).size !== surfaces[key].length) {
            ctx.addIssue({ code: 'custom', message: `surfaces.${key} 不允许重复项`, path: [key] });
          }
        }
      }),
  })
  .strict();
export type HeroVisualPolicy = z.infer<typeof HeroVisualPolicySchema>;
