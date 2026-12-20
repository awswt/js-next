import type { HeroVisualEntry, HeroVisualKind, HeroVisualPolicy, HeroVisualSurface } from '@js/shared';
import { getHeroVisualEntry } from '../../assets/hero-visual-registry';
import {
  getHeroVisualPolicy,
  resolveHeroVisual,
  type HeroPortraitTier,
} from '../../assets/hero-visual-resolver';
import { getUnlockedAscensionTier, type MergedHeroDisplayItem } from '../../assets/hero-visuals';

/**
 * 形象品鉴可手动切换的三种展示形态。
 * 仅作为 UI 层选型辅助：具体展示哪一个仍由 HeroVisualSlot + resolver 按 surface 决定，
 * 只有 resolver 判定「该 surface 的实际首选就是目标形态且绑定存在」时按钮才可点，
 * 避免绕过 resolver 直接读 entry 字段造成按钮亮着但槽位显示别的形态。
 */
export type ShowcaseMode = Extract<HeroVisualKind, 'live2d' | 'model3d' | 'portrait2d'>;

export const SHOWCASE_MODES: readonly ShowcaseMode[] = ['live2d', 'model3d', 'portrait2d'];

export const SHOWCASE_MODE_LABELS: Record<ShowcaseMode, string> = {
  live2d: 'Live2D',
  model3d: '3D 模型',
  portrait2d: '2D 立绘',
};

export const SHOWCASE_MODE_UNAVAILABLE_REASON: Record<ShowcaseMode, string> = {
  live2d: '该武将暂无 Live2D 动态资产',
  model3d: '该武将暂无 3D 模型资产',
  portrait2d: '该武将暂无 2D 静态立绘',
};

export const SHOWCASE_MODE_HINTS: Record<ShowcaseMode, string> = {
  live2d: '动态立绘 · 整体共动安全模式',
  model3d: '拖拽 360° 旋转 · 滚轮/双指缩放',
  portrait2d: '专属静态立绘',
};

/** 形象品鉴默认顺序：有 Live2D 时优先展示动态，其次 3D，再回退 2D。 */
export const SHOWCASE_DEFAULT_ORDER: readonly ShowcaseMode[] = ['live2d', 'model3d', 'portrait2d'];

/** 武将舞台默认顺序：有 Live2D 播 Live2D，否则保持原有全身静态立绘舞台，其次 3D。 */
export const STAGE_DEFAULT_ORDER: readonly ShowcaseMode[] = ['live2d', 'portrait2d', 'model3d'];

/**
 * 各形态的首选展示 surface：Live2D 走舞台、3D 走模型台、2D 立绘走肖像台；
 * 仅当首选 surface 的 resolver 选型不是目标形态时，才尝试其余展示型 surface。
 */
const MODE_SURFACE_PREFERENCE: Record<ShowcaseMode, readonly HeroVisualSurface[]> = {
  live2d: ['stage', 'model', 'portrait'],
  model3d: ['model', 'stage', 'portrait'],
  portrait2d: ['portrait', 'model', 'stage'],
};

export interface ShowcaseModeOption {
  mode: ShowcaseMode;
  label: string;
  available: boolean;
  /** 该模式对应的槽位 surface；不可用时为 null。 */
  surface: HeroVisualSurface | null;
  disabledReason: string | null;
}

export interface HeroShowcasePlan {
  heroId: string;
  tier: HeroPortraitTier;
  hasEntry: boolean;
  options: ShowcaseModeOption[];
  defaultMode: ShowcaseMode | null;
}

export interface ShowcaseSelection {
  mode: ShowcaseMode | null;
  option: ShowcaseModeOption | null;
  surface: HeroVisualSurface | null;
}

export interface ShowcaseOverrideOptions {
  /** 显式传 null 表示该武将无视觉条目；undefined 表示按 heroId 查运行索引。 */
  entry?: HeroVisualEntry | null;
  policy?: HeroVisualPolicy;
}

/**
 * 找出能让 resolver 实际首选为 `mode` 的展示 surface。
 * 例如 model 策略为 model3d→live2d→portrait2d：只有 live2d 存在而 model3d 缺失时，
 * 该 surface 才会解析成 live2d，此时「Live2D」按钮才可点；若 3D 存在，live2d 按钮禁用并由用户先切到 3D 之外
 * 的其他可用形态（由各模式独立 surface 覆盖）。
 */
export function findSurfaceForMode(
  entry: HeroVisualEntry | null | undefined,
  mode: ShowcaseMode,
  tier: HeroPortraitTier,
  policy: HeroVisualPolicy = getHeroVisualPolicy(),
): HeroVisualSurface | null {
  if (!entry) return null;
  for (const surface of MODE_SURFACE_PREFERENCE[mode]) {
    const priority = policy.surfaces[surface];
    if (!priority || !priority.includes(mode)) continue;
    const selection = resolveHeroVisual(entry, { surface, tier, policy });
    if (selection.kind === mode) return surface;
  }
  return null;
}

export function pickPreferredShowcaseMode(
  options: readonly ShowcaseModeOption[],
  order: readonly ShowcaseMode[] = SHOWCASE_DEFAULT_ORDER,
): ShowcaseMode | null {
  for (const mode of order) {
    const option = options.find((item) => item.mode === mode && item.available);
    if (option) return option.mode;
  }
  return options.find((item) => item.available)?.mode ?? null;
}

export function buildHeroShowcasePlan(
  heroId: string,
  tier: HeroPortraitTier = 'tier1',
  overrides?: ShowcaseOverrideOptions,
): HeroShowcasePlan {
  const entry = overrides && 'entry' in overrides ? overrides.entry : getHeroVisualEntry(heroId);
  const policy = overrides?.policy ?? getHeroVisualPolicy();
  const options: ShowcaseModeOption[] = SHOWCASE_MODES.map((mode) => {
    const surface = findSurfaceForMode(entry, mode, tier, policy);
    return {
      mode,
      label: SHOWCASE_MODE_LABELS[mode],
      available: surface !== null,
      surface,
      disabledReason: surface ? null : SHOWCASE_MODE_UNAVAILABLE_REASON[mode],
    };
  });
  return {
    heroId,
    tier,
    hasEntry: Boolean(entry),
    options,
    defaultMode: pickPreferredShowcaseMode(options, SHOWCASE_DEFAULT_ORDER),
  };
}

/**
 * 按用户请求的模式解析最终选型；请求模式不可用（或缺省）时按 `order` 回退到默认可用模式，
 * 因此即使角色缺 3D/Live2D 也能稳定落到 2D 立绘。
 */
export function resolveShowcaseSelection(
  plan: HeroShowcasePlan,
  requestedMode: ShowcaseMode | null | undefined,
  order: readonly ShowcaseMode[] = SHOWCASE_DEFAULT_ORDER,
): ShowcaseSelection {
  if (requestedMode) {
    const requested = plan.options.find((item) => item.mode === requestedMode && item.available);
    if (requested) {
      return { mode: requested.mode, option: requested, surface: requested.surface };
    }
  }
  for (const mode of order) {
    const option = plan.options.find((item) => item.mode === mode && item.available);
    if (option) return { mode: option.mode, option, surface: option.surface };
  }
  const fallback = plan.options.find((item) => item.available) ?? null;
  return fallback
    ? { mode: fallback.mode, option: fallback, surface: fallback.surface }
    : { mode: null, option: null, surface: null };
}

export interface ShowcaseRuntimeStatus {
  text: string;
  fellBack: boolean;
}

/**
 * 槽位实际渲染结果（onResolved）与请求模式不一致时（例如 Live2D 运行时未安装被槽位自动降级），
 * 给出明确的回退提示。
 */
export function describeShowcaseRuntimeStatus(
  requested: ShowcaseMode | null,
  resolved: HeroVisualKind | 'none' | null,
): ShowcaseRuntimeStatus {
  if (!requested) return { text: '该武将暂无可展示形象', fellBack: false };
  if (resolved === null) return { text: SHOWCASE_MODE_HINTS[requested], fellBack: false };
  if (resolved === 'none') return { text: '形象暂不可用，请检查资产包', fellBack: true };
  if (resolved === requested) return { text: SHOWCASE_MODE_HINTS[resolved], fellBack: false };
  return {
    text: `${SHOWCASE_MODE_LABELS[requested]} 暂不可用，已自动回退为${SHOWCASE_MODE_LABELS[resolved]}`,
    fellBack: true,
  };
}

export type HeroGalleryScope = 'all' | 'owned';

/** 形象品鉴图鉴过滤：只做展示筛选，不触碰拥有状态。 */
export function filterHeroGalleryItems(
  items: readonly MergedHeroDisplayItem[],
  scope: HeroGalleryScope,
  query: string,
): MergedHeroDisplayItem[] {
  const keyword = query.trim().toLowerCase();
  return items.filter((item) => {
    if (scope === 'owned' && !item.owned) return false;
    if (!keyword) return true;
    return [item.catalog.name, item.catalog.title, item.templateId, item.catalog.weaponLabel].some((field) =>
      field.toLowerCase().includes(keyword),
    );
  });
}

/** 纯 UI 辅助：把星级映射为 2D 立绘阶位（复用既有解锁规则，避免重复维护）。 */
export function ascensionTierFromStar(star: number): HeroPortraitTier {
  return `tier${getUnlockedAscensionTier(star)}` as HeroPortraitTier;
}
