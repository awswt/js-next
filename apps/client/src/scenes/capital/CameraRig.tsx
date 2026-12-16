import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { PerspectiveCamera } from 'three';
import {
  CAMERA_FOCUS_BOX,
  CAMERA_FOCUS_RADIUS,
  CAMERA_FOV,
  CAMERA_INITIAL_DISTANCE,
  CAMERA_INITIAL_ELEVATION,
  CAMERA_LOOK_Y,
  CAMERA_MAX_DISTANCE,
  CAMERA_MAX_ELEVATION,
  CAMERA_MIN_DISTANCE,
  CAMERA_MIN_ELEVATION,
} from './layout';

/** 位移超过该像素数即锁定为拖拽态（同时与 R3F 的 event.delta 阈值保持一致）。 */
export const CAMERA_DRAG_THRESHOLD = 8;

const CLICK_SUPPRESS_MS = 260;
const PAN_SMOOTHING = 11;
const ZOOM_SMOOTHING = 8;

/** 模块级手势状态：拖拽进行中或刚结束的抑制窗口内为 true，供场景交互节点查询。 */
let dragGestureActive = false;
let suppressClickUntil = 0;

export function isDragGestureActive(): boolean {
  return dragGestureActive || performance.now() < suppressClickUntil;
}

interface PointerSample {
  x: number;
  y: number;
}

interface RigState {
  targetFocusX: number;
  targetFocusZ: number;
  focusX: number;
  focusZ: number;
  targetDistance: number;
  distance: number;
  elevation: number;
  lastTime: number;
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

/**
 * 原生 Pointer Events 相机操控：
 * - 单指 / 鼠标左键拖拽：沿相机右/前方向在 XZ 平面平移焦点（限位 ±4.5 且半径 ≤ 5.2）
 * - 双指捏合 / 滚轮：缩放观察距离（13 ~ 28）
 * - 位移 > 8px 锁定拖拽态；拖拽结束后 260ms 内抑制 click；双指期间不 pan
 * 全部高频状态存 ref，useFrame 内指数阻尼 lerp，绝不 setState / Zustand set。
 */
export function CameraRig() {
  const gl = useThree((state) => state.gl);
  const camera = useThree((state) => state.camera);
  const rigRef = useRef<RigState>({
    targetFocusX: 0,
    targetFocusZ: 0,
    focusX: 0,
    focusZ: 0,
    targetDistance: CAMERA_INITIAL_DISTANCE,
    distance: CAMERA_INITIAL_DISTANCE,
    elevation: CAMERA_INITIAL_ELEVATION,
    lastTime: 0,
  });

  useEffect(() => {
    const dom = gl.domElement;
    const rig = rigRef.current;

    // 以 Canvas 传入的相机初始姿态为起点（避免首帧跳变）
    const offsetY = camera.position.y - CAMERA_LOOK_Y;
    const offsetZ = camera.position.z;
    const initialDistance = clamp(
      Math.hypot(camera.position.x, offsetY, offsetZ),
      CAMERA_MIN_DISTANCE,
      CAMERA_MAX_DISTANCE,
    );
    rig.targetDistance = initialDistance;
    rig.distance = initialDistance;
    rig.elevation = clamp(
      Math.asin(clamp(offsetY / initialDistance, -1, 1)),
      CAMERA_MIN_ELEVATION,
      CAMERA_MAX_ELEVATION,
    );
    rig.targetFocusX = 0;
    rig.focusX = 0;
    rig.targetFocusZ = 0;
    rig.focusZ = 0;

    dom.style.touchAction = 'none';
    const previousCursor = dom.style.cursor;
    dom.style.cursor = 'grab';

    const pointers = new Map<number, PointerSample>();
    let panPointerId: number | null = null;
    let panStartX = 0;
    let panStartY = 0;
    let lastX = 0;
    let lastY = 0;
    let panMoved = false;
    let pinchActive = false;
    let pinchStartDistance = 1;
    let pinchStartTargetDistance = initialDistance;
    let gestureMoved = false;

    const updateCursor = (): void => {
      dom.style.cursor = panMoved && !pinchActive ? 'grabbing' : 'grab';
    };

    const applyPan = (dx: number, dy: number): void => {
      const height = Math.max(1, dom.clientHeight);
      const fovDeg = camera instanceof PerspectiveCamera ? camera.fov : CAMERA_FOV;
      const worldPerPixel = (2 * rig.distance * Math.tan((fovDeg * Math.PI) / 360)) / height;
      // 方位角固定为 0：相机在 +Z 方向俯视；屏幕右 = +X，屏幕前（远离相机）= -Z
      let nextX = rig.targetFocusX - dx * worldPerPixel;
      let nextZ = rig.targetFocusZ + dy * worldPerPixel;
      nextX = clamp(nextX, -CAMERA_FOCUS_BOX, CAMERA_FOCUS_BOX);
      nextZ = clamp(nextZ, -CAMERA_FOCUS_BOX, CAMERA_FOCUS_BOX);
      const length = Math.hypot(nextX, nextZ);
      if (length > CAMERA_FOCUS_RADIUS) {
        const scale = CAMERA_FOCUS_RADIUS / length;
        nextX *= scale;
        nextZ *= scale;
      }
      rig.targetFocusX = nextX;
      rig.targetFocusZ = nextZ;
    };

    const beginPan = (id: number, sample: PointerSample): void => {
      panPointerId = id;
      panStartX = sample.x;
      panStartY = sample.y;
      lastX = sample.x;
      lastY = sample.y;
      panMoved = false;
    };

    const onPointerDown = (event: PointerEvent): void => {
      // 鼠标仅响应左键；中键/右键不参与拖拽
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      try {
        dom.setPointerCapture(event.pointerId);
      } catch {
        // 某些合成事件环境不支持 pointer capture，忽略即可
      }
      if (pointers.size === 1) {
        pinchActive = false;
        gestureMoved = false;
        panMoved = false;
        dragGestureActive = false;
        beginPan(event.pointerId, { x: event.clientX, y: event.clientY });
        updateCursor();
      } else if (pointers.size === 2) {
        // 进入捏合：立即停止 pan，记录起始指距
        pinchActive = true;
        panMoved = false;
        panPointerId = null;
        const samples = [...pointers.values()];
        const first = samples[0];
        const second = samples[1];
        if (first && second) {
          pinchStartDistance = Math.max(1, Math.hypot(first.x - second.x, first.y - second.y));
          pinchStartTargetDistance = rig.targetDistance;
        }
        updateCursor();
      }
    };

    const onPointerMove = (event: PointerEvent): void => {
      const sample = pointers.get(event.pointerId);
      if (!sample) return;
      sample.x = event.clientX;
      sample.y = event.clientY;

      if (pointers.size >= 2) {
        const samples = [...pointers.values()];
        const first = samples[0];
        const second = samples[1];
        if (first && second) {
          const dist = Math.max(1, Math.hypot(first.x - second.x, first.y - second.y));
          const next = clamp(
            pinchStartTargetDistance * (pinchStartDistance / dist),
            CAMERA_MIN_DISTANCE,
            CAMERA_MAX_DISTANCE,
          );
          rig.targetDistance = next;
          if (Math.abs(next - pinchStartTargetDistance) > 0.15) gestureMoved = true;
        }
        return; // 双指期间不 pan
      }

      if (event.pointerId !== panPointerId) return;
      if (!panMoved) {
        const movedX = event.clientX - panStartX;
        const movedY = event.clientY - panStartY;
        if (Math.hypot(movedX, movedY) <= CAMERA_DRAG_THRESHOLD) return;
        panMoved = true;
        gestureMoved = true;
        dragGestureActive = true;
        lastX = event.clientX;
        lastY = event.clientY;
        updateCursor();
        applyPan(movedX, movedY);
        return;
      }
      const dx = event.clientX - lastX;
      const dy = event.clientY - lastY;
      lastX = event.clientX;
      lastY = event.clientY;
      applyPan(dx, dy);
    };

    const onPointerEnd = (event: PointerEvent): void => {
      if (!pointers.has(event.pointerId)) return;
      pointers.delete(event.pointerId);
      try {
        if (dom.hasPointerCapture(event.pointerId)) dom.releasePointerCapture(event.pointerId);
      } catch {
        // 忽略释放失败
      }

      if (pointers.size === 1) {
        // 双指降为单指：以剩余指针为新起点继续 pan，不触发拖拽锁定
        pinchActive = false;
        panMoved = false;
        const entry = [...pointers.entries()][0];
        if (entry) beginPan(entry[0], entry[1]);
        updateCursor();
        return;
      }

      if (pointers.size === 0) {
        if (gestureMoved || panMoved) {
          suppressClickUntil = performance.now() + CLICK_SUPPRESS_MS;
        }
        dragGestureActive = false;
        panPointerId = null;
        pinchActive = false;
        panMoved = false;
        updateCursor();
      }
    };

    const onWheel = (event: WheelEvent): void => {
      event.preventDefault();
      const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
      const factor = Math.exp(clamp(delta, -240, 240) * 0.0014);
      rig.targetDistance = clamp(rig.targetDistance * factor, CAMERA_MIN_DISTANCE, CAMERA_MAX_DISTANCE);
    };

    const onClickCapture = (event: MouseEvent): void => {
      if (performance.now() < suppressClickUntil) {
        event.stopPropagation();
        event.preventDefault();
      }
    };

    dom.addEventListener('pointerdown', onPointerDown);
    dom.addEventListener('pointermove', onPointerMove);
    dom.addEventListener('pointerup', onPointerEnd);
    dom.addEventListener('pointercancel', onPointerEnd);
    dom.addEventListener('lostpointercapture', onPointerEnd);
    dom.addEventListener('wheel', onWheel, { passive: false });
    dom.addEventListener('click', onClickCapture, true);

    return () => {
      dom.removeEventListener('pointerdown', onPointerDown);
      dom.removeEventListener('pointermove', onPointerMove);
      dom.removeEventListener('pointerup', onPointerEnd);
      dom.removeEventListener('pointercancel', onPointerEnd);
      dom.removeEventListener('lostpointercapture', onPointerEnd);
      dom.removeEventListener('wheel', onWheel);
      dom.removeEventListener('click', onClickCapture, true);
      for (const id of pointers.keys()) {
        try {
          if (dom.hasPointerCapture(id)) dom.releasePointerCapture(id);
        } catch {
          // 忽略
        }
      }
      pointers.clear();
      dragGestureActive = false;
      dom.style.cursor = previousCursor;
      dom.style.touchAction = '';
    };
  }, [gl, camera]);

  useFrame((state) => {
    const rig = rigRef.current;
    const now = state.clock.elapsedTime;
    const dt = rig.lastTime === 0 ? 1 / 60 : Math.min(0.05, Math.max(0, now - rig.lastTime));
    rig.lastTime = now;

    const panAlpha = 1 - Math.exp(-PAN_SMOOTHING * dt);
    const zoomAlpha = 1 - Math.exp(-ZOOM_SMOOTHING * dt);
    rig.focusX += (rig.targetFocusX - rig.focusX) * panAlpha;
    rig.focusZ += (rig.targetFocusZ - rig.focusZ) * panAlpha;
    rig.distance += (rig.targetDistance - rig.distance) * zoomAlpha;

    const sinEl = Math.sin(rig.elevation);
    const cosEl = Math.cos(rig.elevation);
    camera.position.set(rig.focusX, CAMERA_LOOK_Y + sinEl * rig.distance, rig.focusZ + cosEl * rig.distance);
    camera.lookAt(rig.focusX, CAMERA_LOOK_Y, rig.focusZ);
    camera.updateMatrixWorld();
  });

  return null;
}
