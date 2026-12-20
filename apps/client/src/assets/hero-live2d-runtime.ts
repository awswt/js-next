import type { HeroLive2DBinding, HeroLive2DRuntime } from '@js/shared';

export interface HeroLive2DMountHandle {
  destroy(): void;
}

export type HeroLive2DMountResult =
  | { ok: true; handle: HeroLive2DMountHandle }
  | { ok: false; reason: string };

/**
 * Live2D 渲染器加载签名：由后续接入的 Cubism/Pixi 适配模块实现并注册。
 * 适配模块只在真正需要 Live2D 时按需加载，未安装/加载失败一律返回 unavailable，
 * 调用方据此自动降级到静态 2D/3D，不阻塞游戏主流程。
 */
export type HeroLive2DRuntimeLoader = (
  host: HTMLElement,
  binding: HeroLive2DBinding,
) => Promise<HeroLive2DMountResult>;

const loaders = new Map<HeroLive2DRuntime, HeroLive2DRuntimeLoader>();

export function registerHeroLive2DRuntime(runtime: HeroLive2DRuntime, loader: HeroLive2DRuntimeLoader): () => void {
  loaders.set(runtime, loader);
  return () => {
    if (loaders.get(runtime) === loader) loaders.delete(runtime);
  };
}

export function unregisterHeroLive2DRuntime(runtime: HeroLive2DRuntime): void {
  loaders.delete(runtime);
}

export function hasHeroLive2DRuntime(runtime: HeroLive2DRuntime): boolean {
  return loaders.has(runtime);
}

export async function mountHeroLive2D(
  host: HTMLElement,
  binding: HeroLive2DBinding,
): Promise<HeroLive2DMountResult> {
  const loader = loaders.get(binding.runtime);
  if (!loader) {
    return { ok: false, reason: `runtime-not-installed:${binding.runtime}` };
  }
  try {
    return await loader(host, binding);
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : 'live2d-mount-failed' };
  }
}
