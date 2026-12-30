import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, type MutableRefObject, type ReactElement } from 'react';
import { Canvas, useFrame, useThree, type GLProps, type RootState } from '@react-three/fiber';
import {
  ACESFilmicToneMapping,
  AdditiveBlending,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  InstancedMesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OctahedronGeometry,
  PerspectiveCamera,
  RingGeometry,
  TorusGeometry,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { BattleReport } from '@js/shared';
import { disposeObject3D } from '../../assets/asset-registry';
import type { QualityLevel } from '../../stores/ui-store';
import { useCampaignStore } from '../../stores/campaign-store';
import { createGameRenderer } from '../renderer-factory';
import { createBattleSharedGeometries, type BattleSharedGeometries } from './battle-geometries';
import { createBattleTextureManager, type BattleTextureManager } from './battle-textures';
import {
  buildBattlePlaybackTimeline,
  getActionPlaybackInfo,
  getSnapshotForActionIndex,
  slotToBattleWorldPosition,
  unitBattleGridKey,
  type BattleUnitFrameState,
} from './battle-timeline';
import { BattleArena } from './BattleArena';
import { clearHeroGlbCache, trimHeroGlbCache } from './hero3d/HeroGlbCache';
import { BattleSceneBackdrop } from './BattleSceneBackdrop';
import { BattleUnitNode, type PlaybackClockState } from './BattleUnitNode';
import { SpiritBeastNode } from './SpiritBeastNode';
import { preloadSpiritBeastModel } from './spirit-beast-assets';
import { getHero3DBlueprint } from './hero3d/hero3d-blueprints';
import { BATTLE_HALO_OPACITY, BATTLE_PEDESTAL_EMISSIVE_BASE } from './battle-perf-constants';
import { BattleVfxLayer } from './BattleVfxLayer';
import { VfxIsolationBoundary } from './VfxIsolationBoundary';
import { BattleTelegraphLayer } from './vfx/BattleTelegraphLayer';
import { parseChapterFromStageId, resolveBattleScene } from './battle-scene-catalog';

export interface BattleStageProps {
  /** 权威战报（只读回放数据源）；休眠保活空壳时为 null */
  report: BattleReport | null;
  /** unitId -> 英雄模板 ID（heroes 表主键，如 hero_gen_69 / hero_gen_95），用于头像、阵营与品质配色；缺失时回退 'hero_main' */
  templateByUnitId: Record<string, string>;
  /** 已播放到的动作序号：全局 TurnActionFrame 线性序号（从 0 开始）；-1 表示开场待机；>= 动作总数表示已结束。由上层播放引擎按节拍推进 */
  actionIndex: number;
  /** 画质档位，来自 useUiStore quality */
  quality: QualityLevel;
  /** 回放倍速（1 / 2 / 3，默认 1），供技能级 VFX 延迟与时长与音频倍速同步 */
  playbackSpeed?: number;
  /** 显式指定章节战场（非主线回放传 null 避免沿用上次主线选中章节造成串场） */
  sceneChapter?: number | null;
  /** 退回主城时暂停渲染循环并保留 WebGLRenderer/Shader 缓存，实现下场战斗零重建。 */
  paused?: boolean;
  /** 画布首帧渲染就绪后回调一次（上层用于隐藏加载态） */
  onReady?: () => void;
}

const QUALITY_DPR: Record<QualityLevel, [number, number]> = {
  ultra: [1, 2],
  balanced: [1, 1.5],
  saver: [1, 1],
};

// 常驻舞台跨战报复用：实例化网格按固定容量分配一次，避免换战报时因单位数变化重建 GPU 缓冲。
const BATTLE_STAGE_MAX_INSTANCES = 24;

const BASE_CAMERA_POS = [-0.35, 9.7, 12.6] as const;
const BASE_CAMERA_TARGET = [0.0, 0.95, -0.1] as const;
const CAMERA_FOV = 41;
const BATTLE_MIN_DISTANCE = 8.5;
const BATTLE_MAX_DISTANCE = 26;
const BATTLE_MIN_ELEVATION = 0.18;
const BATTLE_MAX_ELEVATION = 1.28;
const BATTLE_PAN_LIMIT_X = 6.5;
const BATTLE_PAN_LIMIT_Z = 5.5;

let battleCameraResetCount = 0;

/** 供战斗 HUD 一键平滑重置战场视角（零 React 重渲染）。 */
export function requestBattleCameraReset(): void {
  battleCameraResetCount += 1;
}

function clampBattle(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

const createBattleRenderer: GLProps = (defaultProps) => {
  const canvas = defaultProps.canvas;
  return createGameRenderer({
    ...defaultProps,
    alpha: false,
    antialias: true,
    canvas: canvas instanceof HTMLCanvasElement ? canvas : undefined,
  });
};

/**
 * 战场自由拖转 + 电影震屏叠加相机控制器：
 * - 单指 / 鼠标左键拖拽：360° 自由旋转与俯仰观察整个战台；
 * - 双指拖拽 / 鼠标右键或中键拖拽 / Shift+左键：自由平移战台焦点；
 * - 双指捏合 / 滚轮：自由缩放远近；
 * - 大招与受击的 Trauma 震屏与 FOV Punch 纯增量叠加在玩家当前视角之上，不与手势抢镜。
 */
function BattleCameraController({
  traumaRef,
  clockRef,
}: {
  traumaRef: MutableRefObject<number>;
  clockRef: MutableRefObject<PlaybackClockState>;
}) {
  const { camera, gl, size } = useThree();
  const baseDistance = Math.hypot(
    BASE_CAMERA_POS[0] - BASE_CAMERA_TARGET[0],
    BASE_CAMERA_POS[1] - BASE_CAMERA_TARGET[1],
    BASE_CAMERA_POS[2] - BASE_CAMERA_TARGET[2],
  );
  const baseElevation = Math.asin((BASE_CAMERA_POS[1] - BASE_CAMERA_TARGET[1]) / baseDistance);
  const baseAzimuth = Math.atan2(
    BASE_CAMERA_POS[0] - BASE_CAMERA_TARGET[0],
    BASE_CAMERA_POS[2] - BASE_CAMERA_TARGET[2],
  );

  const rigRef = useRef({
    targetX: BASE_CAMERA_TARGET[0] as number,
    targetY: BASE_CAMERA_TARGET[1] as number,
    targetZ: BASE_CAMERA_TARGET[2] as number,
    focusX: BASE_CAMERA_TARGET[0] as number,
    focusY: BASE_CAMERA_TARGET[1] as number,
    focusZ: BASE_CAMERA_TARGET[2] as number,
    targetAzimuth: baseAzimuth,
    azimuth: baseAzimuth,
    targetElevation: baseElevation,
    elevation: baseElevation,
    targetDistance: baseDistance,
    distance: baseDistance,
    userControlled: false,
    seenResetCount: battleCameraResetCount,
  });
  const cinemaOffsetPos = useMemo(() => new Vector3(), []);
  const cinemaOffsetTarget = useMemo(() => new Vector3(), []);
  const lookVec = useMemo(() => new Vector3(), []);

  useLayoutEffect(() => {
    const aspect = size.width / Math.max(1, size.height);
    const distanceScale = aspect < 1.55 ? Math.min(1.55, 1.55 / Math.max(0.68, aspect)) : 1.0;
    const rig = rigRef.current;
    if (!rig.userControlled) {
      const scaled = clampBattle(baseDistance * distanceScale, BATTLE_MIN_DISTANCE, BATTLE_MAX_DISTANCE);
      rig.targetDistance = scaled;
      rig.distance = scaled;
    }
  }, [baseDistance, size.width, size.height]);

  useEffect(() => {
    const dom = gl.domElement;
    const rig = rigRef.current;
    dom.style.touchAction = 'none';
    const prevCursor = dom.style.cursor;
    dom.style.cursor = 'grab';

    const pointers = new Map<number, { x: number; y: number }>();
    let activeId: number | null = null;
    let mode: 'orbit' | 'pan' = 'orbit';
    let lastX = 0;
    let lastY = 0;
    let pinchStartDist = 1;
    let pinchStartTargetDist = rig.targetDistance;
    let lastMidX = 0;
    let lastMidY = 0;

    const applyPan = (dx: number, dy: number): void => {
      const height = Math.max(1, dom.clientHeight);
      const fovDeg = camera instanceof PerspectiveCamera ? camera.fov : CAMERA_FOV;
      const worldPerPixel = (2 * rig.distance * Math.tan((fovDeg * Math.PI) / 360)) / height;
      const sinAz = Math.sin(rig.azimuth);
      const cosAz = Math.cos(rig.azimuth);
      const rightX = cosAz;
      const rightZ = -sinAz;
      const forwardX = -sinAz;
      const forwardZ = -cosAz;

      rig.targetX = clampBattle(
        rig.targetX + (-dx * rightX + dy * forwardX) * worldPerPixel,
        -BATTLE_PAN_LIMIT_X,
        BATTLE_PAN_LIMIT_X,
      );
      rig.targetZ = clampBattle(
        rig.targetZ + (-dx * rightZ + dy * forwardZ) * worldPerPixel,
        -BATTLE_PAN_LIMIT_Z,
        BATTLE_PAN_LIMIT_Z,
      );
      rig.userControlled = true;
    };

    const onPointerDown = (event: PointerEvent): void => {
      if (event.pointerType === 'mouse' && event.button !== 0 && event.button !== 1 && event.button !== 2) {
        return;
      }
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      try {
        dom.setPointerCapture(event.pointerId);
      } catch {
        // 忽略合成事件环境
      }

      if (pointers.size === 1) {
        activeId = event.pointerId;
        mode =
          event.pointerType === 'mouse' && (event.button === 1 || event.button === 2 || event.shiftKey)
            ? 'pan'
            : 'orbit';
        lastX = event.clientX;
        lastY = event.clientY;
        dom.style.cursor = 'grabbing';
      } else if (pointers.size === 2) {
        activeId = null;
        const [a, b] = [...pointers.values()];
        if (a && b) {
          pinchStartDist = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
          pinchStartTargetDist = rig.targetDistance;
          lastMidX = (a.x + b.x) * 0.5;
          lastMidY = (a.y + b.y) * 0.5;
        }
      }
    };

    const onPointerMove = (event: PointerEvent): void => {
      const sample = pointers.get(event.pointerId);
      if (!sample) return;
      sample.x = event.clientX;
      sample.y = event.clientY;

      if (pointers.size >= 2) {
        const [a, b] = [...pointers.values()];
        if (a && b) {
          const dist = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
          rig.targetDistance = clampBattle(
            pinchStartTargetDist * (pinchStartDist / dist),
            BATTLE_MIN_DISTANCE,
            BATTLE_MAX_DISTANCE,
          );
          const midX = (a.x + b.x) * 0.5;
          const midY = (a.y + b.y) * 0.5;
          const midDx = midX - lastMidX;
          const midDy = midY - lastMidY;
          lastMidX = midX;
          lastMidY = midY;
          if (Math.hypot(midDx, midDy) > 0.4) applyPan(midDx, midDy);
          rig.userControlled = true;
        }
        return;
      }

      if (event.pointerId !== activeId) return;
      const dx = event.clientX - lastX;
      const dy = event.clientY - lastY;
      lastX = event.clientX;
      lastY = event.clientY;

      if (mode === 'pan') {
        applyPan(dx, dy);
      } else {
        rig.targetAzimuth -= dx * 0.0068;
        rig.targetElevation = clampBattle(
          rig.targetElevation + dy * 0.0048,
          BATTLE_MIN_ELEVATION,
          BATTLE_MAX_ELEVATION,
        );
        rig.userControlled = true;
      }
    };

    const onPointerEnd = (event: PointerEvent): void => {
      if (!pointers.has(event.pointerId)) return;
      pointers.delete(event.pointerId);
      try {
        if (dom.hasPointerCapture(event.pointerId)) dom.releasePointerCapture(event.pointerId);
      } catch {
        // 忽略
      }

      if (pointers.size === 1) {
        const remaining = [...pointers.entries()][0];
        if (remaining) {
          activeId = remaining[0];
          mode = 'orbit';
          lastX = remaining[1].x;
          lastY = remaining[1].y;
        }
        return;
      }

      activeId = null;
      dom.style.cursor = 'grab';
    };

    const onWheel = (event: WheelEvent): void => {
      event.preventDefault();
      const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
      const factor = Math.exp(clampBattle(delta, -240, 240) * 0.0014);
      rig.targetDistance = clampBattle(rig.targetDistance * factor, BATTLE_MIN_DISTANCE, BATTLE_MAX_DISTANCE);
      rig.userControlled = true;
    };

    const onContextMenu = (event: MouseEvent): void => {
      event.preventDefault();
    };

    dom.addEventListener('pointerdown', onPointerDown);
    dom.addEventListener('pointermove', onPointerMove);
    dom.addEventListener('pointerup', onPointerEnd);
    dom.addEventListener('pointercancel', onPointerEnd);
    dom.addEventListener('lostpointercapture', onPointerEnd);
    dom.addEventListener('wheel', onWheel, { passive: false });
    dom.addEventListener('contextmenu', onContextMenu);

    return () => {
      dom.removeEventListener('pointerdown', onPointerDown);
      dom.removeEventListener('pointermove', onPointerMove);
      dom.removeEventListener('pointerup', onPointerEnd);
      dom.removeEventListener('pointercancel', onPointerEnd);
      dom.removeEventListener('lostpointercapture', onPointerEnd);
      dom.removeEventListener('wheel', onWheel);
      dom.removeEventListener('contextmenu', onContextMenu);
      dom.style.cursor = prevCursor;
      dom.style.touchAction = '';
    };
  }, [camera, gl]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const rig = rigRef.current;

    if (rig.seenResetCount !== battleCameraResetCount) {
      rig.seenResetCount = battleCameraResetCount;
      const aspect = size.width / Math.max(1, size.height);
      const distanceScale = aspect < 1.55 ? Math.min(1.55, 1.55 / Math.max(0.68, aspect)) : 1.0;
      rig.targetX = BASE_CAMERA_TARGET[0];
      rig.targetY = BASE_CAMERA_TARGET[1];
      rig.targetZ = BASE_CAMERA_TARGET[2];
      rig.targetAzimuth = baseAzimuth;
      rig.targetElevation = baseElevation;
      rig.targetDistance = clampBattle(baseDistance * distanceScale, BATTLE_MIN_DISTANCE, BATTLE_MAX_DISTANCE);
      rig.userControlled = false;
    }

    let shakeX = 0;
    let shakeY = 0;
    let fovPunch = 0;
    if (traumaRef.current > 0.002) {
      const power = traumaRef.current;
      const seed = state.clock.elapsedTime * 58;
      shakeX = Math.sin(seed * 1.7) * power * 0.72;
      shakeY = Math.cos(seed * 2.3) * power * 0.56;
      fovPunch = power * 4.2;
      traumaRef.current = Math.max(0, power - dt * 1.45);
    } else {
      traumaRef.current = 0;
    }

    const alpha = 1 - Math.exp(-11 * dt);
    rig.focusX += (rig.targetX - rig.focusX) * alpha;
    rig.focusY += (rig.targetY - rig.focusY) * alpha;
    rig.focusZ += (rig.targetZ - rig.focusZ) * alpha;
    rig.azimuth += (rig.targetAzimuth - rig.azimuth) * alpha;
    rig.elevation += (rig.targetElevation - rig.elevation) * alpha;
    rig.distance += (rig.targetDistance - rig.distance) * alpha;

    // 仅在玩家未手动接管视角时施加轻量大招/攻击动态推镜，绝不与自由拖动对抗
    let wantPosX = 0;
    let wantPosY = 0;
    let wantPosZ = 0;
    let wantTgtX = 0;
    let wantTgtY = 0;
    let wantTgtZ = 0;
    if (!rig.userControlled) {
      const clock = clockRef.current;
      const action = clock.activeAction;
      const age = clock.age;
      if (action && action.actionType === 'ULTIMATE_SKILL') {
        const actorPos = clock.unitPositions[action.actorId];
        if (actorPos && age < 0.34) {
          wantPosX = actorPos[0] * 0.35;
          wantPosY = -1.6;
          wantPosZ = -2.1;
          wantTgtX = actorPos[0] * 0.42;
          wantTgtY = 0.45;
          wantTgtZ = actorPos[2] * 0.3;
          fovPunch -= 2.8;
        } else if (age < 0.72) {
          wantPosY = 0.35;
          wantPosZ = 0.45;
          fovPunch += 2.0;
        }
      } else if (action && action.actionType === 'NORMAL_ATTACK' && age < 0.4) {
        const firstTarget = action.targetIds[0] ? clock.unitPositions[action.targetIds[0]] : undefined;
        if (firstTarget) {
          wantPosX = firstTarget[0] * 0.1;
          wantPosZ = -0.45;
          wantTgtX = firstTarget[0] * 0.12;
        }
      }
    }

    const cinemaAlpha = 1 - Math.exp(-7.5 * dt);
    cinemaOffsetPos.x += (wantPosX - cinemaOffsetPos.x) * cinemaAlpha;
    cinemaOffsetPos.y += (wantPosY - cinemaOffsetPos.y) * cinemaAlpha;
    cinemaOffsetPos.z += (wantPosZ - cinemaOffsetPos.z) * cinemaAlpha;
    cinemaOffsetTarget.x += (wantTgtX - cinemaOffsetTarget.x) * cinemaAlpha;
    cinemaOffsetTarget.y += (wantTgtY - cinemaOffsetTarget.y) * cinemaAlpha;
    cinemaOffsetTarget.z += (wantTgtZ - cinemaOffsetTarget.z) * cinemaAlpha;

    const sinEl = Math.sin(rig.elevation);
    const cosEl = Math.cos(rig.elevation);
    const sinAz = Math.sin(rig.azimuth);
    const cosAz = Math.cos(rig.azimuth);

    camera.position.set(
      rig.focusX + sinAz * cosEl * rig.distance + cinemaOffsetPos.x + shakeX,
      rig.focusY + sinEl * rig.distance + cinemaOffsetPos.y + shakeY,
      rig.focusZ + cosAz * cosEl * rig.distance + cinemaOffsetPos.z,
    );
    lookVec.set(
      rig.focusX + cinemaOffsetTarget.x,
      rig.focusY + cinemaOffsetTarget.y,
      rig.focusZ + cinemaOffsetTarget.z,
    );
    camera.lookAt(lookVec);

    if (camera instanceof PerspectiveCamera) {
      const nextFov = CAMERA_FOV + fovPunch;
      if (Math.abs(camera.fov - nextFov) > 0.05) {
        camera.fov += (nextFov - camera.fov) * Math.min(1, dt * 10);
        camera.updateProjectionMatrix();
      }
    }
  });

  return null;
}

/**
 * 首帧渲染完成后触发一次 onReady 回调；切换新战报（再战/下一关）时自动重置触发标记。
 */
function FirstFrameNotifier({
  onReady,
  resetKey,
  paused,
}: {
  onReady?: () => void;
  resetKey?: unknown;
  paused?: boolean;
}) {
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;
  const firedRef = useRef(false);

  useEffect(() => {
    firedRef.current = false;
  }, [resetKey, paused]);

  useFrame(() => {
    if (paused || !resetKey || firedRef.current) return;
    firedRef.current = true;
    onReadyRef.current?.();
  });

  return null;
}

/**
 * 着色器异步预编译驱动：
 * - 首次挂载或切换新战报时调用 WebGLRenderer.compileAsync（支持 KHR_parallel_shader_compile 时零主线程卡顿），
 *   把 Arena / Pedestal / Halo / VFX / 灵兽材质编译移出首帧与第 1 回合灵兽降临帧。
 */
function BattleShaderWarmup({ resetKey, paused }: { resetKey: unknown; paused: boolean }) {
  const { gl, scene, camera } = useThree();
  const warmedOnceRef = useRef(false);

  useEffect(() => {
    const compileAsync = (gl as unknown as {
      compileAsync?: (s: typeof scene, c: typeof camera) => Promise<typeof scene>;
    }).compileAsync;
    if (typeof compileAsync !== 'function') return;
    // 休眠壳首次挂载时做一次基础 Arena/VFX 着色器预编译；进入真实战报时延后 550ms 再补编，
    // 避免在进战首帧 16ms 抢跑触发 ANGLE/WebView 同步 getProgramParameter 长任务。
    if (paused && warmedOnceRef.current) return;
    warmedOnceRef.current = true;
    const timer = window.setTimeout(() => {
      void compileAsync.call(gl, scene, camera).catch(() => {
        // 浏览器不支持或上下文切换时静默回退正常按需编译
      });
    }, paused ? 80 : 550);
    return () => window.clearTimeout(timer);
  }, [gl, scene, camera, resetKey, paused]);

  return null;
}

/**
 * 推动当前动作帧的轻量时钟（StrictMode 安全，不触发 React 状态更新）。
 */
function ActionClockDriver({ clockRef }: { clockRef: MutableRefObject<PlaybackClockState> }) {
  useFrame((_, delta) => {
    clockRef.current.age += Math.min(delta, 0.05);
  });
  return null;
}

/**
 * Canvas 内部统一卸载清理：StrictMode 下延迟至宏任务执行，避免误释放正在重建的资源。
 */
function BattleSceneDisposal({
  geometries,
  textureManager,
}: {
  geometries: BattleSharedGeometries;
  textureManager: BattleTextureManager;
}) {
  const scene = useThree((state) => state.scene);
  const aliveRef = useRef(false);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      window.setTimeout(() => {
        if (aliveRef.current) return;
        disposeObject3D(scene);
        geometries.dispose();
        textureManager.dispose();
      }, 0);
    };
  }, [scene, geometries, textureManager]);

  return null;
}

/**
 * 3D 九宫格战斗回放舞台组件（纯只读可视化，零战斗结算逻辑）。
 */
export const BattleStage = memo(function BattleStage({
  report,
  templateByUnitId,
  actionIndex,
  quality,
  playbackSpeed = 1,
  sceneChapter,
  paused = false,
  onReady,
}: BattleStageProps): ReactElement {
  const timeline = useMemo(() => (report ? buildBattlePlaybackTimeline(report) : null), [report]);
  const snapshot = useMemo(
    () =>
      timeline
        ? getSnapshotForActionIndex(timeline, actionIndex)
        : { roundNumber: 0, unitsById: {} as Record<string, BattleUnitFrameState> },
    [timeline, actionIndex],
  );
  const playbackInfo = useMemo(
    () =>
      timeline
        ? getActionPlaybackInfo(timeline, actionIndex)
        : {
            round: 0,
            phase: 'opening' as const,
            action: null,
            spiritAction: null,
          },
    [timeline, actionIndex],
  );

  const sharedGeometries = useMemo(() => createBattleSharedGeometries(), []);
  const textureManager = useMemo(() => createBattleTextureManager(), []);
  // 所有单位的阵营/满怒光环合并为 1 次实例化绘制，颜色亮度承载透明度，避免每单位额外透明批次。
  const auraMeshRef = useRef<InstancedMesh>(null);
  const auraMaterial = useMemo(
    () =>
      new MeshBasicMaterial({
        color: '#ffffff',
        transparent: true,
        opacity: 1,
        blending: AdditiveBlending,
        depthWrite: false,
        side: DoubleSide,
        toneMapped: false,
        forceSinglePass: true,
      }),
    [],
  );
  // StrictMode 安全清理：开发态双挂载会先执行一次 cleanup，延迟到宏任务并在重新挂载时取消释放，
  // 避免提前 dispose 仍在使用的光环材质（与 BattleUnitNode / CapitalScene 的 aliveRef 模式一致）。
  const auraMaterialAliveRef = useRef(false);
  useEffect(() => {
    auraMaterialAliveRef.current = true;
    return () => {
      auraMaterialAliveRef.current = false;
      window.setTimeout(() => {
        if (auraMaterialAliveRef.current) return;
        auraMaterial.dispose();
      }, 0);
    };
  }, [auraMaterial]);

  // 全员接地软阴影 + 品阶底座 + RED/GOD 背光神环：由各 BattleUnitNode 逐帧写入共享实例矩阵，
  // 全队合计至多 4 次绘制（取代此前每单位 3~5 个独立网格，满编 8v8 时仅这几项就超 60 次）。
  const shadowMeshRef = useRef<InstancedMesh>(null);
  const pedestalMeshRef = useRef<InstancedMesh>(null);
  const haloRedMeshRef = useRef<InstancedMesh>(null);
  const haloGodMeshRef = useRef<InstancedMesh>(null);
  const unitBaseAssets = useMemo(
    () => {
      const haloRing = new TorusGeometry(0.62, 0.024, 8, 32).toNonIndexed();
      const haloGodParts: BufferGeometry[] = [haloRing.clone()];
      const haloOuter = new TorusGeometry(0.78, 0.016, 6, 36).toNonIndexed();
      haloGodParts.push(haloOuter);
      const haloGem = new OctahedronGeometry(0.065, 0).toNonIndexed();
      for (let i = 0; i < 6; i += 1) {
        const ang = (i / 6) * Math.PI * 2;
        const gemClone = haloGem.clone();
        gemClone.translate(Math.cos(ang) * 0.78, Math.sin(ang) * 0.78, 0);
        haloGodParts.push(gemClone);
      }
      haloGem.dispose();
      const haloGodGeometry = mergeGeometries(haloGodParts, false) ?? haloGodParts[0]!;
      for (const part of haloGodParts) {
        if (part !== haloGodGeometry) part.dispose();
      }
      // 底座：发光色随品阶变化（旧版每单位独立材质），这里保持同一份材质，
      // 把「品阶环色 × 原自发光强度」写入实例色，片元阶段乘到自发光项上。
      const pedestalMaterial = new MeshStandardMaterial({
        color: '#18243b',
        roughness: 0.35,
        metalness: 0.75,
        emissive: '#ffffff',
        emissiveIntensity: BATTLE_PEDESTAL_EMISSIVE_BASE,
      });
      pedestalMaterial.onBeforeCompile = (shader) => {
        // Three.js 片元阶段对 instanceColor 启用的是 USE_COLOR（varying vec4 vColor），
        // 直接替换 #include <color_fragment> 以避免把发光缩放比误乘入 diffuseColor，
        // 仅将 vColor.rgb 乘入 totalEmissiveRadiance（vec3）复刻品阶发光色与强度。
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <color_fragment>',
          '#ifdef USE_COLOR\n\ttotalEmissiveRadiance *= vColor.rgb;\n#endif',
        );
      };
      pedestalMaterial.customProgramCacheKey = () => 'battle-pedestal-instanced-emissive';
      return {
        shadowGeometry: new RingGeometry(0.01, 0.68, 20),
        pedestalGeometry: new CylinderGeometry(0.52, 0.6, 0.1, 8),
        haloRedGeometry: haloRing,
        haloGodGeometry,
        shadowMaterial: new MeshBasicMaterial({
          color: '#030712',
          transparent: true,
          opacity: 0.56,
          depthWrite: false,
          side: DoubleSide,
          forceSinglePass: true,
        }),
        pedestalMaterial,
        haloMaterial: new MeshBasicMaterial({
          color: '#ffffff',
          transparent: true,
          opacity: BATTLE_HALO_OPACITY,
          blending: AdditiveBlending,
          depthWrite: false,
          side: DoubleSide,
          toneMapped: false,
          forceSinglePass: true,
        }),
      };
    },
    [],
  );
  const unitBaseAliveRef = useRef(false);
  useEffect(() => {
    unitBaseAliveRef.current = true;
    return () => {
      unitBaseAliveRef.current = false;
      window.setTimeout(() => {
        if (unitBaseAliveRef.current) return;
        unitBaseAssets.shadowGeometry.dispose();
        unitBaseAssets.pedestalGeometry.dispose();
        unitBaseAssets.haloRedGeometry.dispose();
        unitBaseAssets.haloGodGeometry.dispose();
        unitBaseAssets.shadowMaterial.dispose();
        unitBaseAssets.pedestalMaterial.dispose();
        unitBaseAssets.haloMaterial.dispose();
      }, 0);
    };
  }, [unitBaseAssets]);

  // 退出战斗休眠时温和裁剪 GLB 缓存（保留最近 32 套热缓存骨架，避免下场开战 467ms 重解码重上传）；
  // 仅当省电画质彻底卸载组件时才全量释放 GLB 缓存。
  const glbCacheAliveRef = useRef(false);
  useEffect(() => {
    if (paused) {
      trimHeroGlbCache(32);
    }
  }, [paused]);
  useEffect(() => {
    glbCacheAliveRef.current = true;
    return () => {
      glbCacheAliveRef.current = false;
      window.setTimeout(() => {
        if (!glbCacheAliveRef.current) clearHeroGlbCache();
      }, 0);
    };
  }, []);

  const unitPositions = useMemo(() => {
    const map: Record<string, readonly [number, number, number]> = {};
    if (!report) return map;
    for (const unit of report.finalUnits) {
      map[unit.id] = slotToBattleWorldPosition(unit.side, unit.slot, unit.gridRow, unit.gridCol);
    }
    return map;
  }, [report]);

  // Ch.80：本场战报实际出现的技能集合（优先排布灵兽技能，再排武将技能），仅供技能级 VFX 预热。
  const { skillQueries, spiritSkillNames } = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{ skillId: string | null; skillName: string | null }> = [];
    const spiritSeen = new Set<string>();
    const spiritNames: string[] = [];
    for (const round of report?.rounds ?? []) {
      for (const spiritAction of round.spiritActions ?? []) {
        const sName = spiritAction.skillName?.trim() || null;
        if (!sName) continue;
        if (!spiritSeen.has(sName)) {
          spiritSeen.add(sName);
          spiritNames.push(sName);
        }
        const key = `null|${sName}`;
        if (!seen.has(key)) {
          seen.add(key);
          list.push({ skillId: null, skillName: sName });
        }
      }
      for (const action of round.actions ?? []) {
        const skillId = action.skillId ?? null;
        const skillName = action.skillName ?? null;
        if (!skillId && !skillName) continue;
        const key = `${skillId}|${skillName}`;
        if (seen.has(key)) continue;
        seen.add(key);
        list.push({ skillId, skillName });
      }
    }
    return { skillQueries: list, spiritSkillNames: spiritNames };
  }, [report]);

  const clockRef = useRef<PlaybackClockState>({
    actionIndex: -1,
    triggerToken: 0,
    age: 0,
    activeAction: null,
    activeSpiritAction: null,
    unitPositions: {},
  });
  const traumaRef = useRef(0);

  useEffect(() => {
    traumaRef.current = 0;
  }, [report]);

  useEffect(() => {
    clockRef.current.actionIndex = actionIndex;
    clockRef.current.triggerToken += 1;
    clockRef.current.age = 0;
    clockRef.current.activeAction = playbackInfo.action;
    clockRef.current.activeSpiritAction = playbackInfo.spiritAction;
    clockRef.current.unitPositions = unitPositions;
  }, [report, actionIndex, playbackInfo.action, playbackInfo.spiritAction, unitPositions]);

  const occupiedSlots = useMemo(() => {
    const set = new Set<string>();
    for (const unit of Object.values(snapshot.unitsById)) {
      if (unit.alive) set.add(unitBattleGridKey(unit));
    }
    return set;
  }, [snapshot.unitsById]);

  const { actingKey, targetedKeys, targetedIdSet } = useMemo(() => {
    const act = playbackInfo.action;
    const tKeys = new Set<string>();
    const tIds = new Set<string>();
    let aKey: string | null = null;
    if (act) {
      const actorUnit = snapshot.unitsById[act.actorId];
      if (actorUnit) aKey = unitBattleGridKey(actorUnit);
      for (const tid of act.targetIds) {
        tIds.add(tid);
        const tUnit = snapshot.unitsById[tid];
        if (tUnit) tKeys.add(unitBattleGridKey(tUnit));
      }
      for (const ev of act.events) {
        if ('targetId' in ev) {
          tIds.add(ev.targetId);
          const tUnit = snapshot.unitsById[ev.targetId];
          if (tUnit) tKeys.add(unitBattleGridKey(tUnit));
        }
      }
    }
    const spiritAct = playbackInfo.spiritAction;
    if (spiritAct) {
      for (const tid of spiritAct.targetIds) {
        tIds.add(tid);
        const tUnit = snapshot.unitsById[tid];
        if (tUnit) tKeys.add(unitBattleGridKey(tUnit));
      }
      for (const ev of spiritAct.events) {
        if ('targetId' in ev) {
          tIds.add(ev.targetId);
          const tUnit = snapshot.unitsById[ev.targetId];
          if (tUnit) tKeys.add(unitBattleGridKey(tUnit));
        }
      }
    }
    return { actingKey: aKey, targetedKeys: tKeys, targetedIdSet: tIds };
  }, [playbackInfo.action, playbackInfo.spiritAction, snapshot.unitsById]);

  const handleCreated = useCallback((state: RootState) => {
    // 战场采用「顶点色卡通渲染 + 加法透明光效」的轻量前向管线：
    // 不使用实时阴影贴图与后期合成（每帧 DrawCall 预算 < 80），明暗层次由材质与假底座阴影承担。
    state.gl.shadowMap.enabled = false;
    state.gl.toneMapping = ACESFilmicToneMapping;
    state.gl.toneMappingExposure = 1.04;
  }, []);

  const orderedUnits = useMemo(() => {
    if (!report) return [];
    return report.finalUnits
      .map((meta) => snapshot.unitsById[meta.id])
      .filter((u): u is NonNullable<typeof u> => u !== undefined);
  }, [report, snapshot.unitsById]);

  // 背光神环实例槽位：GOD（环+外环+六芒星）/ RED（单环）各占一个桶，同桶共用 1 次绘制。
  const haloSlots = useMemo(() => {
    const slots = new Map<string, { bucket: 'RED' | 'GOD'; slot: number }>();
    let redCount = 0;
    let godCount = 0;
    for (const unit of orderedUnits) {
      const templateId = templateByUnitId[unit.id] || 'hero_main';
      const quality = getHero3DBlueprint(templateId).quality;
      if (quality === 'GOD') slots.set(unit.id, { bucket: 'GOD', slot: godCount++ });
      else if (quality === 'RED') slots.set(unit.id, { bucket: 'RED', slot: redCount++ });
    }
    return { slots, redCount, godCount };
  }, [orderedUnits, templateByUnitId]);

  // 神环颜色只取角色 3D 蓝图光色，入场时写入一次实例色；同时同步阴影/底座/光环实例数，避免空战报在原点残留幽灵网格。
  useLayoutEffect(() => {
    if (shadowMeshRef.current) shadowMeshRef.current.count = orderedUnits.length;
    if (pedestalMeshRef.current) pedestalMeshRef.current.count = orderedUnits.length;
    if (auraMeshRef.current) auraMeshRef.current.count = orderedUnits.length;
    const redMesh = haloRedMeshRef.current;
    const godMesh = haloGodMeshRef.current;
    if (redMesh) redMesh.count = haloSlots.redCount;
    if (godMesh) godMesh.count = haloSlots.godCount;
    const color = new Color();
    for (const unit of orderedUnits) {
      const info = haloSlots.slots.get(unit.id);
      if (!info) continue;
      const mesh = info.bucket === 'GOD' ? godMesh : redMesh;
      if (!mesh) continue;
      const templateId = templateByUnitId[unit.id] || 'hero_main';
      color.set(getHero3DBlueprint(templateId).palette.glow);
      mesh.setColorAt(info.slot, color);
    }
    if (redMesh?.instanceColor) redMesh.instanceColor.needsUpdate = true;
    if (godMesh?.instanceColor) godMesh.instanceColor.needsUpdate = true;
  }, [orderedUnits, haloSlots, templateByUnitId]);

  // 本场参战灵兽（按权威战报 spiritActions 去重，每侧一只，用于 3D 舞台挂点渲染）。
  const battleSpirits = useMemo(() => {
    const bySide = new Map<'PLAYER' | 'ENEMY', { side: 'PLAYER' | 'ENEMY'; beastId: number; beastName: string }>();
    for (const round of report?.rounds ?? []) {
      for (const spiritAction of round.spiritActions ?? []) {
        if (!bySide.has(spiritAction.side)) {
          bySide.set(spiritAction.side, {
            side: spiritAction.side,
            beastId: spiritAction.beastId,
            beastName: spiritAction.beastName,
          });
        }
      }
    }
    return [...bySide.values()];
  }, [report]);

  // 提前预热本场参战灵兽 3D 模型，避免第 1 回合灵兽降临帧才按需加载触发卡顿或动作错拍。
  useEffect(() => {
    for (const spirit of battleSpirits) {
      preloadSpiritBeastModel(spirit.beastId, undefined, quality);
    }
  }, [battleSpirits, quality]);

  const selectedStageId = useCampaignStore((state) => state.selectedStageId);
  const effectiveSceneChapter =
    sceneChapter !== undefined ? sceneChapter : parseChapterFromStageId(selectedStageId);
  const battleScene = useMemo(
    () => resolveBattleScene(effectiveSceneChapter),
    [effectiveSceneChapter],
  );
  const arenaMood = useMemo(() => {
    const ch = effectiveSceneChapter ?? 1;
    if (ch >= 71) return { bg: '#0c2329', fog: '#20525c' }; // 秘境试炼（镇妖塔/地宫/无尽幻境）
    if (ch >= 57) return { bg: '#26131c', fog: '#61333b' }; // 西游终章（大闹天宫/地府）
    if (ch >= 25) return { bg: '#1a1536', fog: '#483b75' }; // 封神篇（十绝阵/诛仙阵/万仙阵）
    return { bg: '#14233f', fog: '#384e73' }; // 三国篇（落日烽火）
  }, [effectiveSceneChapter]);

  return (
    <div
      className="absolute inset-0 overflow-hidden"
      style={{ backgroundColor: arenaMood.bg }}
      data-battle-round={playbackInfo.round}
      data-battle-phase={playbackInfo.phase}
      data-battle-scene={battleScene.id}
      data-battle-paused={paused ? 'true' : undefined}
    >
      <Canvas
        className="h-full w-full"
        frameloop={paused ? 'never' : 'always'}
        dpr={QUALITY_DPR[quality]}
        gl={createBattleRenderer}
        camera={{
          position: [BASE_CAMERA_POS[0], BASE_CAMERA_POS[1], BASE_CAMERA_POS[2]],
          fov: CAMERA_FOV,
          near: 0.1,
          far: 180,
        }}
        onCreated={handleCreated}
      >
        <BattleSceneDisposal geometries={sharedGeometries} textureManager={textureManager} />
        <BattleShaderWarmup resetKey={report} paused={paused} />
        <FirstFrameNotifier onReady={onReady} resetKey={report} paused={paused} />
        <ActionClockDriver clockRef={clockRef} />
        <BattleCameraController traumaRef={traumaRef} clockRef={clockRef} />

        <color attach="background" args={[arenaMood.bg]} />
        <fog attach="fog" args={[arenaMood.fog, 28, 92]} />

        {report ? (
          <BattleSceneBackdrop key={battleScene.url} url={battleScene.url} sceneId={battleScene.id} />
        ) : null}
        <BattleArena
          quality={quality}
          geometries={sharedGeometries}
          occupiedSlots={occupiedSlots}
          actingKey={actingKey}
          targetedKeys={targetedKeys}
        />

        <instancedMesh
          ref={shadowMeshRef}
          args={[unitBaseAssets.shadowGeometry, unitBaseAssets.shadowMaterial, BATTLE_STAGE_MAX_INSTANCES]}
          frustumCulled={false}
          dispose={null}
        />

        <instancedMesh
          ref={pedestalMeshRef}
          args={[unitBaseAssets.pedestalGeometry, unitBaseAssets.pedestalMaterial, BATTLE_STAGE_MAX_INSTANCES]}
          frustumCulled={false}
          dispose={null}
        />

        <instancedMesh
          ref={haloRedMeshRef}
          args={[unitBaseAssets.haloRedGeometry, unitBaseAssets.haloMaterial, BATTLE_STAGE_MAX_INSTANCES]}
          frustumCulled={false}
          renderOrder={3}
          dispose={null}
        />

        <instancedMesh
          ref={haloGodMeshRef}
          args={[unitBaseAssets.haloGodGeometry, unitBaseAssets.haloMaterial, BATTLE_STAGE_MAX_INSTANCES]}
          frustumCulled={false}
          renderOrder={3}
          dispose={null}
        />

        <instancedMesh
          ref={auraMeshRef}
          args={[sharedGeometries.unitPedestalRing, auraMaterial, BATTLE_STAGE_MAX_INSTANCES]}
          frustumCulled={false}
          renderOrder={2}
          dispose={null}
        />

        <group name="battle-units">
          {orderedUnits.map((unit, unitIndex) => {
            const templateId = templateByUnitId[unit.id] || 'hero_main';
            const isActing = playbackInfo.action?.actorId === unit.id;
            const isTargeted = targetedIdSet.has(unit.id);
            const haloInfo = haloSlots.slots.get(unit.id);
            return (
              <BattleUnitNode
                key={`${unit.side}:${unit.slot}`}
                unit={unit}
                templateId={templateId}
                geometries={sharedGeometries}
                textureManager={textureManager}
                clockRef={clockRef}
                isActing={isActing}
                isTargeted={isTargeted}
                auraMeshRef={auraMeshRef}
                shadowMeshRef={shadowMeshRef}
                pedestalMeshRef={pedestalMeshRef}
                haloMeshRef={
                  haloInfo ? (haloInfo.bucket === 'GOD' ? haloGodMeshRef : haloRedMeshRef) : null
                }
                haloSlot={haloInfo ? haloInfo.slot : -1}
                unitIndex={unitIndex}
              />
            );
          })}
        </group>

        {battleSpirits.length > 0 ? (
          <group name="battle-spirits">
            {battleSpirits.map((spirit) => (
              <SpiritBeastNode
                key={`spirit:${spirit.side}:${spirit.beastId}`}
                side={spirit.side}
                beastId={spirit.beastId}
                quality={quality}
                playbackSpeed={playbackSpeed}
                clockRef={clockRef}
              />
            ))}
          </group>
        ) : null}

        <BattleTelegraphLayer clockRef={clockRef} />
        <VfxIsolationBoundary>
          <BattleVfxLayer
            clockRef={clockRef}
            templateByUnitId={templateByUnitId}
            traumaRef={traumaRef}
            resetKey={report}
            skillQueries={skillQueries}
            spiritSkillNames={spiritSkillNames}
            playbackSpeed={playbackSpeed}
          />
        </VfxIsolationBoundary>

      </Canvas>
    </div>
  );
});

export default BattleStage;
