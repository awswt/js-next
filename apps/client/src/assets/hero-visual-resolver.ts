import {
  HERO_VISUAL_KINDS,
  HeroVisualPolicySchema,
  type Hero2DBinding,
  type Hero3DBinding,
  type HeroLive2DBinding,
  type HeroVisualEntry,
  type HeroVisualKind,
  type HeroVisualPolicy,
  type HeroVisualSurface,
} from '@js/shared';
import rawHeroVisualPolicy from '../../../../data/tables/seed/hero-visual-policy.json';

export type HeroPortraitTier = 'tier1' | 'tier2' | 'tier3';

export interface HeroVisualRequest {
  surface: HeroVisualSurface;
  /** 仅 portrait2d 生效；缺省按 tier1 尝试。 */
  tier?: HeroPortraitTier;
  /** 运行时已知不可用的形态（例如 Live2D 渲染器未安装/挂载失败），解析时跳过。 */
  unavailableKinds?: readonly HeroVisualKind[];
  /** 默认使用 data/tables/seed/hero-visual-policy.json；单测可注入策略。 */
  policy?: HeroVisualPolicy;
}

export type HeroVisualSelection =
  | { kind: 'live2d'; binding: HeroLive2DBinding }
  | { kind: 'model3d'; binding: Hero3DBinding }
  | { kind: 'portrait2d'; url: string; tier?: HeroPortraitTier | 'avatar' }
  | { kind: 'none'; reason: 'no-entry' | 'no-asset' };

function buildEmergencyPolicy(): HeroVisualPolicy {
  // data/tables 配置损坏时只保留任何场景都能显示的 2D 静态图，避免白屏。
  return {
    schemaVersion: 1,
    surfaces: {
      stage: ['portrait2d'],
      roster: ['portrait2d'],
      battle: ['portrait2d'],
      portrait: ['portrait2d'],
      model: ['portrait2d'],
    },
  };
}

let activePolicy: HeroVisualPolicy = buildEmergencyPolicy();
const parsedPolicy = HeroVisualPolicySchema.safeParse(rawHeroVisualPolicy);
if (parsedPolicy.success) {
  activePolicy = parsedPolicy.data;
} else {
  console.warn(
    '[hero-visual-resolver] hero-visual-policy.json 校验失败，已降级为仅静态 2D 策略',
    parsedPolicy.error.issues.slice(0, 3),
  );
}

export function getHeroVisualPolicy(): HeroVisualPolicy {
  return activePolicy;
}

/** 按请求层级取静态立绘 URL；缺失时依次回退 tier1/2/3 与头像。 */
export function selectHeroPortrait2D(
  portrait2d: Hero2DBinding | null | undefined,
  tier: HeroPortraitTier = 'tier1',
): { url: string; tier: HeroPortraitTier | 'avatar' } | null {
  if (!portrait2d) return null;
  const order: HeroPortraitTier[] = [tier, 'tier1', 'tier2', 'tier3'];
  const seen = new Set<HeroPortraitTier>();
  for (const candidate of order) {
    if (seen.has(candidate)) continue;
    seen.add(candidate);
    const url = portrait2d[candidate];
    if (url) return { url, tier: candidate };
  }
  if (portrait2d.avatar) return { url: portrait2d.avatar, tier: 'avatar' };
  return null;
}

/**
 * 纯函数表现层选型：按策略顺序挑选第一个「已绑定且运行器可用」的视觉形态。
 * 不访问 DOM/WebGL，不抛异常；索引缺失或资产缺席时返回 none 供 UI 安全占位。
 */
export function resolveHeroVisual(
  entry: HeroVisualEntry | null | undefined,
  request: HeroVisualRequest,
): HeroVisualSelection {
  if (!entry) return { kind: 'none', reason: 'no-entry' };
  const policy = request.policy ?? activePolicy;
  const unavailable = new Set<HeroVisualKind>(request.unavailableKinds ?? []);
  const priority = policy.surfaces[request.surface].filter((kind) => HERO_VISUAL_KINDS.includes(kind));
  for (const kind of priority) {
    if (unavailable.has(kind)) continue;
    if (kind === 'live2d' && entry.live2d) {
      return { kind: 'live2d', binding: entry.live2d };
    }
    if (kind === 'model3d' && entry.model3d) {
      return { kind: 'model3d', binding: entry.model3d };
    }
    if (kind === 'portrait2d') {
      const selected = selectHeroPortrait2D(entry.portrait2d, request.tier);
      if (selected) return { kind: 'portrait2d', url: selected.url, tier: selected.tier };
    }
  }
  return { kind: 'none', reason: 'no-asset' };
}
