import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { PerspectiveCamera } from 'three';
import {
  CAMERA_FOCUS_BOX,
  CAMERA_FOCUS_RADIUS,
  CAMERA_FOV,
  CAMERA_INITIAL_AZIMUTH,
  CAMERA_INITIAL_DISTANCE,
  CAMERA_INITIAL_ELEVATION,
  CAMERA_LOOK_Y,
  CAMERA_MAX_DISTANCE,
  CAMERA_MAX_ELEVATION,
  CAMERA_MIN_DISTANCE,
  CAMERA_MIN_ELEVATION,
} from './layout';
import { CAMERA_DRAG_THRESHOLD, DragGestureGuard } from './drag-gesture-guard';

export { CAMERA_DRAG_THRESHOLD } from './drag-gesture-guard';

const ORBIT_SMOOTHING = 11;
const PAN_SMOOTHING = 11;
const ZOOM_SMOOTHING = 9;
const ORBIT_YAW_SPEED = 0.0064;
const ORBIT_PITCH_SPEED = 0.0046;

/** 模块级手势状态：拖拽进行中或刚结束的抑制窗口内为 true，供场景交互节点与气泡查询。 */
const gestureGuard = new DragGestureGuard();
let resetRequestCount = 0;

export function isDragGestureActive(): boolean {
  return gestureGuard.isBlocking(performance.now());
}

/** 供 HUD 一键回正主城视角（零 React 重渲染）。 */
export function requestCapitalCameraReset(): void {
  resetRequestCount += 1;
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
  targetAzimuth: number;
  azimuth: number;
  targetElevation: number;
  elevation: number;
  targetDistance: number;
  distance: number;
  lastTime: number;
  seenResetCount: number;
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

/**
 * 手游级 360° 浮空仙城环视相机操控（原生 Pointer Events，兼容手机触屏与桌面键鼠）：
 * - 单指 / 鼠标左键拖拽：360° 水平旋转 + 平滑俯仰角调节
 * - 双指拖拽 / 鼠标右键或中键拖拽 / Shift+左键：沿当前镜头朝向在 XZ 平面平移
 * - 双指捏合 / 滚轮：缩放观察距离
 * - 位移 > 8px（或累计行程 > 8px）锁定拖拽态，拖拽后 240ms 内抑制误点击；useFrame 指数阻尼零 setState
 * - P2#3 修复：pointermove/up 监听挂在 window 上（拖拽移出画布或在 HUD 按钮上松手也能收尾），
 *   并在 window 捕获阶段拦截拖拽尾部的 click 事件（同时保护 3D 事件球与 HUD 奇遇快捷按钮）。
 */
export function CameraRig() {
  const gl = useThree((state) => state.gl);
  const camera = useThree((state) => state.camera);
  const rigRef = useRef<RigState>({
    targetFocusX: 0,
    targetFocusZ: 0,
    focusX: 0,
    focusZ: 0,
    targetAzimuth: CAMERA_INITIAL_AZIMUTH,
    azimuth: CAMERA_INITIAL_AZIMUTH,
    targetElevation: CAMERA_INITIAL_ELEVATION,
    elevation: CAMERA_INITIAL_ELEVATION,
    targetDistance: CAMERA_INITIAL_DISTANCE,
    distance: CAMERA_INITIAL_DISTANCE,
    lastTime: 0,
    seenResetCount: resetRequestCount,
  });

  useEffect(() => {
    const dom = gl.domElement;
    const rig = rigRef.current;

    const offsetX = camera.position.x;
    const offsetY = camera.position.y - CAMERA_LOOK_Y;
    const offsetZ = camera.position.z;
    const initialDistance = clamp(
      Math.hypot(offsetX, offsetY, offsetZ),
      CAMERA_MIN_DISTANCE,
      CAMERA_MAX_DISTANCE,
    );
    const initialElevation = clamp(
      Math.asin(clamp(offsetY / initialDistance, -1, 1)),
      CAMERA_MIN_ELEVATION,
      CAMERA_MAX_ELEVATION,
    );
    const initialAzimuth = Math.atan2(offsetX, offsetZ);

    rig.targetDistance = initialDistance;
    rig.distance = initialDistance;
    rig.targetElevation = initialElevation;
    rig.elevation = initialElevation;
    rig.targetAzimuth = initialAzimuth;
    rig.azimuth = initialAzimuth;
    rig.targetFocusX = 0;
    rig.focusX = 0;
    rig.targetFocusZ = 0;
    rig.focusZ = 0;

    dom.style.touchAction = 'none';
    const previousCursor = dom.style.cursor;
    dom.style.cursor = 'grab';

    let activePointerId: number | null = null;
    let activeMode: 'orbit' | 'pan' = 'orbit';
    let startX = 0;
    let startY = 0;
    let lastX = 0;
    let lastY = 0;
    let moved = false;
    let pinchActive = false;
    let pinchStartDistance = 1;
    let pinchStartTargetDistance = initialDistance;
    let lastPinchMidX = 0;
    let lastPinchMidY = 0;

    const updateCursor = (): void => {
      dom.style.cursor = moved && !pinchActive ? 'grabbing' : 'grab';
    };

    const applyOrbit = (dx: number, dy: number): void => {
      rig.targetAzimuth -= dx * ORBIT_YAW_SPEED;
      rig.targetElevation = clamp(
        rig.targetElevation + dy * ORBIT_PITCH_SPEED,
        CAMERA_MIN_ELEVATION,
        CAMERA_MAX_ELEVATION,
      );
    };

    const applyPan = (dx: number, dy: number): void => {
      const height = Math.max(1, dom.clientHeight);
      const fovDeg = camera instanceof PerspectiveCamera ? camera.fov : CAMERA_FOV;
      const worldPerPixel = (2 * rig.distance * Math.tan((fovDeg * Math.PI) / 360)) / height;
      const sinAz = Math.sin(rig.azimuth);
      const cosAz = Math.cos(rig.azimuth);
      // 相机当前水平右向量 = (cosAz, -sinAz)，屏幕上方指向相机前方 = (-sinAz, -cosAz)
      const rightX = cosAz;
      const rightZ = -sinAz;
      const forwardX = -sinAz;
      const forwardZ = -cosAz;

      let nextX = rig.targetFocusX + (-dx * rightX + dy * forwardX) * worldPerPixel;
      let nextZ = rig.targetFocusZ + (-dx * rightZ + dy * forwardZ) * worldPerPixel;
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

    const beginSingleDrag = (id: number, sample: PointerSample, mode: 'orbit' | 'pan'): void => {
      activePointerId = id;
      activeMode = mode;
      startX = sample.x;
      startY = sample.y;
      lastX = sample.x;
      lastY = sample.y;
      moved = false;
    };

    const onPointerDown = (event: PointerEvent): void => {
      if (event.pointerType === 'mouse' && event.button !== 0 && event.button !== 1 && event.button !== 2) {
        return;
      }
      gestureGuard.pointerDown(event.pointerId, event.clientX, event.clientY);
      const activePoints = gestureGuard.listPositions();
      try {
        dom.setPointerCapture(event.pointerId);
      } catch {
        // 合成事件环境不支持 pointer capture 时忽略
      }

      if (activePoints.length === 1) {
        pinchActive = false;
        moved = false;
        const isPanButton =
          event.pointerType === 'mouse' && (event.button === 1 || event.button === 2 || event.shiftKey);
        beginSingleDrag(event.pointerId, { x: event.clientX, y: event.clientY }, isPanButton ? 'pan' : 'orbit');
        updateCursor();
      } else if (activePoints.length >= 2) {
        pinchActive = true;
        moved = false;
        activePointerId = null;
        const first = activePoints[0];
        const second = activePoints[1];
        if (first && second) {
          pinchStartDistance = Math.max(1, Math.hypot(first.x - second.x, first.y - second.y));
          pinchStartTargetDistance = rig.targetDistance;
          lastPinchMidX = (first.x + second.x) * 0.5;
          lastPinchMidY = (first.y + second.y) * 0.5;
        }
        updateCursor();
      }
    };

    const onPointerMove = (event: PointerEvent): void => {
      if (!gestureGuard.has(event.pointerId)) return;
      gestureGuard.pointerMove(event.pointerId, event.clientX, event.clientY);
      const sample = gestureGuard.getPosition(event.pointerId);
      if (!sample) return;

      if (gestureGuard.size >= 2 || pinchActive) {
        const samples = gestureGuard.listPositions();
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

          const midX = (first.x + second.x) * 0.5;
          const midY = (first.y + second.y) * 0.5;
          const midDx = midX - lastPinchMidX;
          const midDy = midY - lastPinchMidY;
          lastPinchMidX = midX;
          lastPinchMidY = midY;
          if (Math.hypot(midDx, midDy) > 0.5) {
            applyPan(midDx, midDy);
          }
          if (Math.abs(next - pinchStartTargetDistance) > 0.15) {
            rig.targetDistance = next;
          }
        }
        return;
      }

      if (event.pointerId !== activePointerId) return;
      if (!moved) {
        const movedX = event.clientX - startX;
        const movedY = event.clientY - startY;
        if (Math.hypot(movedX, movedY) <= CAMERA_DRAG_THRESHOLD) return;
        moved = true;
        lastX = event.clientX;
        lastY = event.clientY;
        updateCursor();
        if (activeMode === 'pan') applyPan(movedX, movedY);
        else applyOrbit(movedX, movedY);
        return;
      }
      const dx = event.clientX - lastX;
      const dy = event.clientY - lastY;
      lastX = event.clientX;
      lastY = event.clientY;
      if (activeMode === 'pan') applyPan(dx, dy);
      else applyOrbit(dx, dy);
    };

    const onPointerEnd = (event: PointerEvent): void => {
      if (!gestureGuard.has(event.pointerId)) return;
      // 先从守卫移除再释放捕获，防止 releasePointerCapture 同步触发 lostpointercapture 重入
      gestureGuard.pointerUp(event.pointerId, performance.now());
      try {
        if (dom.hasPointerCapture(event.pointerId)) dom.releasePointerCapture(event.pointerId);
      } catch {
        // 忽略释放失败
      }

      const remaining = gestureGuard.listPositions();
      if (remaining.length === 1) {
        // 多指手势中仍按住一指：继续保持抑制，直到全部手指抬起后再进入 240ms 窗口
        pinchActive = false;
        moved = false;
        const entry = remaining[0];
        if (entry) beginSingleDrag(entry.id, entry, 'orbit');
        updateCursor();
        return;
      }

      if (remaining.length === 0) {
        activePointerId = null;
        pinchActive = false;
        moved = false;
        updateCursor();
      }
    };

    const onWheel = (event: WheelEvent): void => {
      event.preventDefault();
      const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
      const factor = Math.exp(clamp(delta, -240, 240) * 0.0014);
      rig.targetDistance = clamp(rig.targetDistance * factor, CAMERA_MIN_DISTANCE, CAMERA_MAX_DISTANCE);
    };

    const onContextMenu = (event: MouseEvent): void => {
      event.preventDefault();
    };

    const onClickCapture = (event: MouseEvent): void => {
      if (gestureGuard.isBlocking(performance.now())) {
        event.stopPropagation();
        event.preventDefault();
      }
    };

    const onWindowBlur = (): void => {
      for (const point of gestureGuard.listPositions()) {
        try {
          if (dom.hasPointerCapture(point.id)) dom.releasePointerCapture(point.id);
        } catch {
          // 忽略
        }
      }
      gestureGuard.reset(performance.now(), true);
      activePointerId = null;
      pinchActive = false;
      moved = false;
      updateCursor();
    };

    dom.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerEnd);
    window.addEventListener('pointercancel', onPointerEnd);
    dom.addEventListener('lostpointercapture', onPointerEnd);
    dom.addEventListener('wheel', onWheel, { passive: false });
    dom.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('click', onClickCapture, true);
    window.addEventListener('blur', onWindowBlur);

    return () => {
      dom.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerEnd);
      window.removeEventListener('pointercancel', onPointerEnd);
      dom.removeEventListener('lostpointercapture', onPointerEnd);
      dom.removeEventListener('wheel', onWheel);
      dom.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('click', onClickCapture, true);
      window.removeEventListener('blur', onWindowBlur);
      for (const point of gestureGuard.listPositions()) {
        try {
          if (dom.hasPointerCapture(point.id)) dom.releasePointerCapture(point.id);
        } catch {
          // 忽略
        }
      }
      gestureGuard.reset(performance.now(), false);
      dom.style.cursor = previousCursor;
      dom.style.touchAction = '';
    };
  }, [gl, camera]);

  useFrame((state) => {
    const rig = rigRef.current;
    const now = state.clock.elapsedTime;
    const dt = rig.lastTime === 0 ? 1 / 60 : Math.min(0.05, Math.max(0, now - rig.lastTime));
    rig.lastTime = now;

    if (rig.seenResetCount !== resetRequestCount) {
      rig.seenResetCount = resetRequestCount;
      rig.targetFocusX = 0;
      rig.targetFocusZ = 0;
      rig.targetAzimuth = CAMERA_INITIAL_AZIMUTH;
      rig.targetElevation = CAMERA_INITIAL_ELEVATION;
      rig.targetDistance = CAMERA_INITIAL_DISTANCE;
    }

    const orbitAlpha = 1 - Math.exp(-ORBIT_SMOOTHING * dt);
    const panAlpha = 1 - Math.exp(-PAN_SMOOTHING * dt);
    const zoomAlpha = 1 - Math.exp(-ZOOM_SMOOTHING * dt);

    rig.focusX += (rig.targetFocusX - rig.focusX) * panAlpha;
    rig.focusZ += (rig.targetFocusZ - rig.focusZ) * panAlpha;
    rig.azimuth += (rig.targetAzimuth - rig.azimuth) * orbitAlpha;
    rig.elevation += (rig.targetElevation - rig.elevation) * orbitAlpha;
    rig.distance += (rig.targetDistance - rig.distance) * zoomAlpha;

    const sinEl = Math.sin(rig.elevation);
    const cosEl = Math.cos(rig.elevation);
    const sinAz = Math.sin(rig.azimuth);
    const cosAz = Math.cos(rig.azimuth);

    camera.position.set(
      rig.focusX + sinAz * cosEl * rig.distance,
      CAMERA_LOOK_Y + sinEl * rig.distance,
      rig.focusZ + cosAz * cosEl * rig.distance,
    );
    camera.lookAt(rig.focusX, CAMERA_LOOK_Y, rig.focusZ);
    camera.updateMatrixWorld();
  });

  return null;
}
