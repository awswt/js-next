import {
  HeroVisualIndexSchema,
  type Hero3DBinding,
  type HeroLive2DBinding,
  type HeroVisualEntry,
  type HeroVisualIndex,
} from '@js/shared';
import rawHeroArtAliases from './hero-art-aliases.generated.json';
import rawHeroVisualIndex from './hero-visual-index.generated.json';

const HERO_ART_ALIASES = rawHeroArtAliases as Readonly<Record<string, string>>;

const EMPTY_INDEX: HeroVisualIndex = {
  schemaVersion: 1,
  generatedAt: 'invalid',
  heroes: {},
};

/** 校验任意索引 JSON；供单测与注册表初始化共用。 */
export function parseHeroVisualIndex(raw: unknown): HeroVisualIndex | null {
  const parsed = HeroVisualIndexSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

function loadBuiltInIndex(): HeroVisualIndex {
  const parsed = HeroVisualIndexSchema.safeParse(rawHeroVisualIndex);
  if (parsed.success) return parsed.data;
  console.warn(
    '[hero-visual-registry] 生成的视觉索引未通过契约校验，已降级为空索引（游戏仍可运行）',
    parsed.error.issues.slice(0, 3),
  );
  return EMPTY_INDEX;
}

/**
 * 客户端唯一视觉索引（由 tools/art-ingest 从 public 资产 + 已批准运行包生成）。
 * 严禁在此手写按模板 ID 的白名单；新增 Live2D/3D 资产只需重新运行导入器。
 */
export const HERO_VISUAL_INDEX: HeroVisualIndex = loadBuiltInIndex();

export function getHeroVisualIndex(): HeroVisualIndex {
  return HERO_VISUAL_INDEX;
}

function lookupEntry(templateId: string | null | undefined): HeroVisualEntry | null {
  if (!templateId) return null;
  const heroes = HERO_VISUAL_INDEX.heroes;
  if (Object.prototype.hasOwnProperty.call(heroes, templateId)) {
    return heroes[templateId] ?? null;
  }
  // 53 名显式同名补录武将复用基准武将的视觉绑定；未知 ID 依然严格返回 null。
  if (Object.prototype.hasOwnProperty.call(HERO_ART_ALIASES, templateId)) {
    const targetId = HERO_ART_ALIASES[templateId];
    if (targetId && Object.prototype.hasOwnProperty.call(heroes, targetId)) {
      return heroes[targetId] ?? null;
    }
  }
  return null;
}

/** 只按当前武将 ID 精确查找，绝不跨武将借用视觉资产。 */
export function getHeroVisualEntry(templateId: string | null | undefined): HeroVisualEntry | null {
  return lookupEntry(templateId);
}

export function getHeroModel3DBinding(templateId: string | null | undefined): Hero3DBinding | null {
  return lookupEntry(templateId)?.model3d ?? null;
}

export function getHeroModel3DUrl(templateId: string | null | undefined): string | null {
  return getHeroModel3DBinding(templateId)?.entry ?? null;
}

export function hasHeroModel3D(templateId: string | null | undefined): boolean {
  return getHeroModel3DBinding(templateId) !== null;
}

export function getHeroLive2DBinding(templateId: string | null | undefined): HeroLive2DBinding | null {
  return lookupEntry(templateId)?.live2d ?? null;
}

export function getHeroLive2DUrl(templateId: string | null | undefined): string | null {
  return getHeroLive2DBinding(templateId)?.entry ?? null;
}

export function hasHeroLive2D(templateId: string | null | undefined): boolean {
  return getHeroLive2DBinding(templateId) !== null;
}

/** 当前索引中拥有专属 3D 绑定的武将 ID（动态来自索引，非手写白名单）。 */
export function listHeroModel3DIds(): string[] {
  return Object.entries(HERO_VISUAL_INDEX.heroes)
    .filter(([, entry]) => Boolean(entry.model3d))
    .map(([id]) => id)
    .sort((a, b) => a.localeCompare(b));
}

/** 当前索引中拥有 Live2D 绑定的武将 ID（当前阶段可为空）。 */
export function listHeroLive2DIds(): string[] {
  return Object.entries(HERO_VISUAL_INDEX.heroes)
    .filter(([, entry]) => Boolean(entry.live2d))
    .map(([id]) => id)
    .sort((a, b) => a.localeCompare(b));
}
