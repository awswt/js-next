import { describe, expect, it, vi } from 'vitest';
import {
  AnimationMixer,
  Group,
  Mesh,
  MeshStandardMaterial,
  BoxGeometry,
  VectorKeyframeTrack,
  AnimationClip,
} from 'three';
import {
  disposeBeastRuntimeResources,
  stabilizeBeastMaterials,
} from '../scenes/capital/beast-roster';
import {
  EVENT_BUBBLE_GAP,
  FALLBACK_EVENT_MODEL_HEIGHT,
  computeEventOverlayMetrics,
  resolveEventModelHeight,
  resolveLoadedBeastHeight,
} from '../scenes/capital/city-event-metrics';
import {
  GROUND_Y,
} from '../scenes/capital/layout';
import {
  forEachReadyBubble,
  registerBubbleAnchor,
  registerBubbleElement,
  clearBubbleRegistry,
} from '../scenes/capital/bubble-registry';
import {
  CAMERA_DRAG_THRESHOLD,
  GESTURE_CLICK_SUPPRESS_MS,
  DragGestureGuard,
} from '../scenes/capital/drag-gesture-guard';

describe('Wave A1 P2#1：气泡锚点随加载后灵兽实际高度动态抬升', () => {
  it('BEAST 未加载时用占位模型高度，加载后用灵兽真实高度（混沌 3.12m 高于白虎 2.27m）', () => {
    const placeholderHeight = 1.6;
    const placeholderMetrics = computeEventOverlayMetrics(
      resolveEventModelHeight(placeholderHeight, null),
    );
    const hundunHeight = resolveLoadedBeastHeight(3.12, new Group());
    const hundunMetrics = computeEventOverlayMetrics(
      resolveEventModelHeight(placeholderHeight, hundunHeight),
    );

    expect(placeholderMetrics.bubbleY).toBeCloseTo(placeholderHeight + EVENT_BUBBLE_GAP, 5);
    expect(hundunMetrics.bubbleY).toBeCloseTo(3.12 + EVENT_BUBBLE_GAP, 5);
    expect(hundunMetrics.bubbleY).toBeGreaterThan(placeholderMetrics.bubbleY + 1.4);
  });

  it('高度缺失/非法值安全回退，不产生 NaN 锚点', () => {
    expect(resolveEventModelHeight(1.5, 0)).toBe(1.5);
    expect(resolveEventModelHeight(1.5, -2)).toBe(1.5);
    expect(resolveEventModelHeight(1.5, Number.NaN)).toBe(1.5);
    expect(resolveEventModelHeight(Number.NaN, null)).toBe(FALLBACK_EVENT_MODEL_HEIGHT);

    const metrics = computeEventOverlayMetrics(Number.NaN);
    expect(Number.isFinite(metrics.bubbleY)).toBe(true);
    expect(Number.isFinite(metrics.hitCenterY)).toBe(true);
    expect(metrics.hitRadius).toBeGreaterThanOrEqual(1.05);
  });

  it('root 包围盒兜底高度计算正常', () => {
    const root = new Group();
    const child = new Mesh(new BoxGeometry(1, 4.2, 1), new MeshStandardMaterial());
    child.position.y = 2.1;
    root.add(child);
    expect(resolveLoadedBeastHeight(0, root)).toBeCloseTo(4.2, 5);
  });

  it('bubble-registry 原地更新锚点后 BubbleProjector 每帧读取到新高度（不重建 DOM 元素）', () => {
    clearBubbleRegistry();
    try {
      const bubbleId = 'event:hundun-test';
      registerBubbleAnchor(bubbleId, [4.5, GROUND_Y + 2.32, -2.5]);
      const el = { dataset: {} } as unknown as HTMLElement;
      registerBubbleElement(bubbleId, el);

      const placeholderY = GROUND_Y + computeEventOverlayMetrics(1.6).bubbleY;
      registerBubbleAnchor(bubbleId, [4.5, placeholderY, -2.5]);
      // 灵兽加载完成 → 用同一 bubbleId 重新注册锚点（CityEventNode effect 依赖 bubbleY 触发）
      registerBubbleAnchor(bubbleId, [4.5, GROUND_Y + 3.12 + EVENT_BUBBLE_GAP, -2.5]);

      const visited: Array<{ y: number; sameElement: boolean }> = [];
      forEachReadyBubble((anchor, element) => {
        visited.push({ y: anchor[1], sameElement: element === el });
      });
      expect(visited).toHaveLength(1);
      expect(visited[0]?.y).toBeCloseTo(GROUND_Y + 3.12 + EVENT_BUBBLE_GAP, 5);
      expect(visited[0]?.sameElement).toBe(true);
    } finally {
      clearBubbleRegistry();
    }
  });
});

describe('Wave A1 P2#2：灵兽材质克隆防污染与 AnimationMixer 资源释放', () => {
  it('stabilizeBeastMaterials 克隆材质而非原地修改共享材质，源材质保持不变', () => {
    const sharedBlend = new MeshStandardMaterial({
      transparent: true,
      depthWrite: false,
      alphaTest: 0.1,
    });
    const opaqueMat = new MeshStandardMaterial({ transparent: false });
    const root = new Group();
    const meshA = new Mesh(new BoxGeometry(1, 1, 1), sharedBlend);
    const meshB = new Mesh(new BoxGeometry(1, 1, 1), sharedBlend);
    const meshOpaque = new Mesh(new BoxGeometry(1, 1, 1), opaqueMat);
    root.add(meshA, meshB, meshOpaque);

    const owned = stabilizeBeastMaterials(root);

    // 共享源材质完全未被修改（其他场景复用不受污染）
    expect(sharedBlend.transparent).toBe(true);
    expect(sharedBlend.alphaTest).toBeCloseTo(0.1, 5);
    expect(sharedBlend.depthWrite).toBe(false);

    // 同一源材质在本实例内复用同一个克隆体，返回 1 份可释放材质
    expect(owned).toHaveLength(1);
    expect(meshA.material).toBe(owned[0]);
    expect(meshB.material).toBe(owned[0]);
    expect(meshA.material).not.toBe(sharedBlend);
    const converted = owned[0] as MeshStandardMaterial;
    expect(converted.transparent).toBe(false);
    expect(converted.depthWrite).toBe(true);
    expect(converted.alphaTest).toBeGreaterThanOrEqual(0.45);
    expect(meshA.castShadow).toBe(true);
    expect(meshB.castShadow).toBe(true);

    // OPAQUE 材质保持原引用且不额外克隆
    expect(meshOpaque.material).toBe(opaqueMat);
    expect(owned).not.toContain(opaqueMat);
  });

  it('disposeBeastRuntimeResources 执行 stopAllAction + uncacheRoot 并释放克隆材质', () => {
    const root = new Group();
    const bone = new Group();
    bone.name = 'Bone1';
    root.add(bone);

    const clip = new AnimationClip('stand', 1, [
      new VectorKeyframeTrack('Bone1.position', [0, 1], [0, 0, 0, 0, 1, 0]),
    ]);
    const mixer = new AnimationMixer(root);
    const action = mixer.clipAction(clip);
    action.play();
    mixer.update(0.25);

    const stopSpy = vi.spyOn(mixer, 'stopAllAction');
    const uncacheSpy = vi.spyOn(mixer, 'uncacheRoot');

    const rootObj = new Group();
    const blend = new MeshStandardMaterial({ transparent: true });
    rootObj.add(new Mesh(new BoxGeometry(1, 1, 1), blend));
    const owned = stabilizeBeastMaterials(rootObj);
    const disposeSpy = vi.spyOn(owned[0]!, 'dispose');
    const sourceDisposeSpy = vi.spyOn(blend, 'dispose');

    disposeBeastRuntimeResources({ root, mixer, ownedMaterials: owned });

    expect(stopSpy).toHaveBeenCalledTimes(1);
    expect(uncacheSpy).toHaveBeenCalledWith(root);
    expect(action.isRunning()).toBe(false);
    expect(disposeSpy).toHaveBeenCalledTimes(1);
    expect(sourceDisposeSpy).not.toHaveBeenCalled();

    // uncacheRoot 清空缓存后重新请求动作会创建全新实例，证明缓存已被释放
    const recreated = mixer.clipAction(clip);
    expect(recreated).not.toBe(action);
  });

  it('无动画/未加载完成即卸载（root/mixer 为 null）时清理安全不抛错', () => {
    const mat = new MeshStandardMaterial();
    const disposeSpy = vi.spyOn(mat, 'dispose');
    expect(() =>
      disposeBeastRuntimeResources({ root: null, mixer: null, ownedMaterials: [mat] }),
    ).not.toThrow();
    expect(disposeSpy).toHaveBeenCalledTimes(1);
  });
});

describe('Wave A1 P2#3：三次拖拽视角不误触完成岛屿事件的守卫回归', () => {
  it('阈值边界：<=8px 视为点击，>8px 锁定拖拽并在松手后 240ms 内抑制 click', () => {
    const guard = new DragGestureGuard();
    guard.pointerDown(1, 100, 100);
    guard.pointerMove(1, 108, 100); // 恰好 8px
    expect(guard.moved).toBe(false);
    guard.pointerUp(1, 1000);
    expect(guard.isBlocking(1005)).toBe(false);

    guard.pointerDown(2, 100, 100);
    guard.pointerMove(2, 108.5, 100); // 8.5px > 阈值
    expect(guard.moved).toBe(true);
    expect(guard.isBlocking(1005)).toBe(true);
    guard.pointerUp(2, 1100);
    expect(guard.shouldIgnoreClick(0, 1100 + GESTURE_CLICK_SUPPRESS_MS - 1)).toBe(true);
    expect(guard.shouldIgnoreClick(0, 1100 + GESTURE_CLICK_SUPPRESS_MS + 1)).toBe(false);
  });

  it('连续三次拖拽视角后松手：三次 click（含 R3F delta=0 与 HUD 按钮 click）全部被拦截', () => {
    const guard = new DragGestureGuard();
    let now = 1000;
    for (let i = 0; i < 3; i += 1) {
      guard.pointerDown(10 + i, 900, 400);
      guard.pointerMove(10 + i, 1060, 460);
      guard.pointerMove(10 + i, 1200, 420);
      now += 120;
      guard.pointerUp(10 + i, now);
      // 模拟浏览器紧随 pointerup 发出的 DOM click（落在 3 个奇遇模型或右侧 3 个快捷按钮上）
      expect(guard.shouldIgnoreClick(0, now + 16)).toBe(true);
      // 模拟松手 100ms 后手指惯性抖动触发的二次 click
      expect(guard.shouldIgnoreClick(2, now + 100)).toBe(true);
    }
    // 窗口期过后，正常点击事件恢复可用
    expect(guard.shouldIgnoreClick(0, now + GESTURE_CLICK_SUPPRESS_MS + 50)).toBe(false);
  });

  it('往复小滑动再回到起点 8px 内仍识别为拖拽（累计行程 > 阈值）', () => {
    const guard = new DragGestureGuard();
    guard.pointerDown(1, 0, 0);
    guard.pointerMove(1, 6, 0);
    guard.pointerMove(1, -5, 0); // 净位移仅 5px，但累计行程 17px
    expect(guard.moved).toBe(true);
    guard.pointerUp(1, 500);
    expect(guard.isBlocking(520)).toBe(true);
  });

  it('双指捏合抬起一指（旧 size===1 分支漏洞）不会关闭抑制窗口', () => {
    const guard = new DragGestureGuard();
    guard.pointerDown(1, 100, 100);
    guard.pointerMove(1, 130, 100);
    guard.pointerDown(2, 300, 100);
    expect(guard.size).toBe(2);

    guard.pointerUp(2, 1000); // 抬起第二指，还剩一指按住
    expect(guard.size).toBe(1);
    expect(guard.isBlocking(1010)).toBe(true);
    expect(guard.shouldIgnoreClick(0, 1010)).toBe(true);

    guard.pointerUp(1, 1100); // 最后一指抬起
    expect(guard.isBlocking(1100 + GESTURE_CLICK_SUPPRESS_MS - 1)).toBe(true);
    expect(guard.isBlocking(1100 + GESTURE_CLICK_SUPPRESS_MS + 1)).toBe(false);
  });

  it('未超阈值的纯点击可正常触发，且不被后续残留指针永久锁死', () => {
    const guard = new DragGestureGuard();
    guard.pointerDown(7, 200, 200);
    expect(guard.isBlocking(1000)).toBe(false); // 未移动时 isBlocking 不误锁点击本身
    guard.pointerUp(7, 1010);
    expect(guard.shouldIgnoreClick(0, 1015)).toBe(false);

    // 模拟捕获丢失残留指针未收到 up → 窗口 blur / 卸载 reset 清理且开启抑制
    guard.pointerDown(8, 50, 50);
    guard.pointerMove(8, 120, 50);
    guard.reset(2000, true);
    expect(guard.size).toBe(0);
    expect(guard.isBlocking(2000 + 50)).toBe(true);
    expect(guard.isBlocking(2000 + GESTURE_CLICK_SUPPRESS_MS + 10)).toBe(false);
  });

  it('非跟踪指针（起点在 HUD 按钮上的点击）不会污染相机守卫', () => {
    const guard = new DragGestureGuard();
    guard.pointerDown(1, 100, 100);
    guard.pointerMove(1, 200, 100);
    guard.pointerUp(1, 1000);

    // 鼠标按钮点击发生在 HUD 上（不在 dom 触发 pointerdown），未调用 guard.pointerDown：
    guard.pointerUp(99, 1010); // 未知 id no-op
    expect(guard.isBlocking(1010)).toBe(true); // 仍在画布拖拽后的 240ms 窗口内，继续拦截
    expect(CAMERA_DRAG_THRESHOLD).toBe(8);
  });
});
