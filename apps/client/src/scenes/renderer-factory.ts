import {
  ACESFilmicToneMapping,
  PCFShadowMap,
  SRGBColorSpace,
  WebGLRenderer,
} from 'three';
import type { WebGLRendererParameters } from 'three';

export type RenderBackend = 'webgl2';

/**
 * 决策 D2：Phase 3 锁定 WebGL2 稳定渲染基线，保证 Android 12 WebView（MuMu）零黑屏。
 * 后续若接入 WebGPU/TSL，只需新增 RendererBackendAdapter 实现并替换此处注入，
 * 场景层不直接依赖具体渲染器构造细节。
 */
export const ACTIVE_RENDER_BACKEND: RenderBackend = 'webgl2';

export interface RendererBackendAdapter {
  readonly backend: RenderBackend;
  create(parameters?: WebGLRendererParameters): WebGLRenderer;
}

export function createGameRenderer(parameters: WebGLRendererParameters = {}): WebGLRenderer {
  const renderer = new WebGLRenderer({
    antialias: true,
    alpha: false,
    stencil: false,
    powerPreference: 'high-performance',
    ...parameters,
  });

  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.setClearColor('#071d24', 1);
  // 生产环境关闭着色器错误日志读取：每次程序链接后同步调用 getProgramInfoLog/getShaderInfoLog
  // 在 Android WebView 驱动上会阻塞数百毫秒（进战首帧卡顿主因），仅开发期保留诊断输出。
  if (import.meta.env.PROD) {
    renderer.debug.checkShaderErrors = false;
  }

  return renderer;
}

export const WEBGL2_RENDERER_BACKEND: RendererBackendAdapter = {
  backend: 'webgl2',
  create: createGameRenderer,
};
