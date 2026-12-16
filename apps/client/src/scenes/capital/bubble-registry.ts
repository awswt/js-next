/**
 * 主城悬浮气泡的「世界坐标锚点 ↔ DOM 元素」注册表。
 *
 * 设计动机：
 * - 气泡是常规 DOM（需要原生按钮、文本、倒计时），但必须跟随 3D 投影位置；
 * - 不使用 drei <Html>（它会为每个气泡额外 createRoot，在开发态 StrictMode 首挂演练中
 *   于渲染期间同步 root.unmount() 触发 React 警告，且每个气泡多一棵 React 根）；
 * - 3D 节点在 effect 中注册锚点，DOM 气泡在 effect 中注册元素，BubbleProjector 在
 *   useFrame 内读取本表并把投影结果直接写入元素 style.transform（不经过任何 React 状态）。
 */

export type BubbleWorldAnchor = readonly [number, number, number];

const anchors = new Map<string, BubbleWorldAnchor>();
const elements = new Map<string, HTMLElement>();

export function registerBubbleAnchor(id: string, world: BubbleWorldAnchor): void {
  anchors.set(id, world);
}

export function unregisterBubbleAnchor(id: string): void {
  anchors.delete(id);
}

export function registerBubbleElement(id: string, element: HTMLElement | null): void {
  if (element) elements.set(id, element);
  else elements.delete(id);
}

/** 仅遍历「锚点与 DOM 元素都已就绪」的气泡 */
export function forEachReadyBubble(
  visit: (anchor: BubbleWorldAnchor, element: HTMLElement) => void,
): void {
  for (const [id, anchor] of anchors) {
    const element = elements.get(id);
    if (element) visit(anchor, element);
  }
}

/** 仅供单元测试使用：清空注册表，避免用例间串扰 */
export function clearBubbleRegistry(): void {
  anchors.clear();
  elements.clear();
}

/** 仅供单元测试使用：读取当前已注册数量 */
export function bubbleRegistrySize(): { anchors: number; elements: number } {
  return { anchors: anchors.size, elements: elements.size };
}
