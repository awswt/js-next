import { Box3, Vector3, type Object3D } from 'three';

/** 事件模型顶点到 DOM 气泡锚点的垂直间距（米） */
export const EVENT_BUBBLE_GAP = 0.72;
/** 包围盒异常或缺失时的兜底高度（米） */
export const FALLBACK_EVENT_MODEL_HEIGHT = 1.5;

/**
 * 取加载后灵兽的真实高度（米）：优先用归一化流程返回的蒙皮包围盒高度，
 * 缺失/非法时退回 root 包围盒测量。
 */
export function resolveLoadedBeastHeight(normalizedHeight: number, root: Object3D): number {
  if (Number.isFinite(normalizedHeight) && normalizedHeight > 0) return normalizedHeight;
  const box = new Box3().setFromObject(root);
  const size = box.getSize(new Vector3());
  if (Number.isFinite(size.y) && size.y > 0) return size.y;
  return FALLBACK_EVENT_MODEL_HEIGHT;
}

/** BEAST 模型加载完成后，气泡锚点与命中球切换为实际灵兽高度（如混沌 3.12m）；未加载时用占位高度。 */
export function resolveEventModelHeight(
  placeholderHeight: number,
  loadedBeastHeight: number | null,
): number {
  if (loadedBeastHeight !== null && Number.isFinite(loadedBeastHeight) && loadedBeastHeight > 0) {
    return loadedBeastHeight;
  }
  if (Number.isFinite(placeholderHeight) && placeholderHeight > 0) return placeholderHeight;
  return FALLBACK_EVENT_MODEL_HEIGHT;
}

export interface EventOverlayMetrics {
  /** 相对地面 GROUND_Y 的气泡高度（米） */
  bubbleY: number;
  hitCenterY: number;
  hitRadius: number;
}

export function computeEventOverlayMetrics(modelHeight: number): EventOverlayMetrics {
  const safeHeight =
    Number.isFinite(modelHeight) && modelHeight > 0 ? modelHeight : FALLBACK_EVENT_MODEL_HEIGHT;
  return {
    bubbleY: safeHeight + EVENT_BUBBLE_GAP,
    hitCenterY: safeHeight * 0.42,
    hitRadius: Math.max(1.05, safeHeight * 0.58),
  };
}
