import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, type MutableRefObject, type ReactElement } from 'react';
import { Canvas, useFrame, useThree, type GLProps, type RootState } from '@react-three/fiber';
import {
  ACESFilmicToneMapping,
  AdditiveBlending,
  DoubleSide,
  InstancedMesh,
  MeshBasicMaterial,
} from 'three';
import type { BattleReport } from '@js/shared';
import { disposeObject3D } from '../../assets/asset-registry';
import type { QualityLevel } from '../../stores/ui-store';
import { createGameRenderer } from '../renderer-factory';
import { createBattleSharedGeometries, type BattleSharedGeometries } from './battle-geometries';
import { createBattleTextureManager, type BattleTextureManager } from './battle-textures';
import {
  buildBattlePlaybackTimeline,
  getActionPlaybackInfo,
  getSnapshotForActionIndex,
  slotToBattleWorldPosition,
} from './battle-timeline';
import { BattleArena } from './BattleArena';
import { BattleUnitNode, type PlaybackClockState } from './BattleUnitNode';
import { BattleVfxLayer } from './BattleVfxLayer';

export interface BattleStageProps {
  /** 权威战报（只读回放数据源） */
  report: BattleReport;
  /** unitId -> 英雄模板 ID（heroes 表主键，如 hero_zhaoyun / hero_dianwei），用于头像、阵营与品质配色；缺失时回退 'hero_main' */
  templateByUnitId: Record<string, string>;
  /** 已播放到的动作序号：全局 TurnActionFrame 线性序号（从 0 开始）；-1 表示开场待机；>= 动作总数表示已结束。由上层播放引擎按节拍推进 */
  actionIndex: number;
  /** 画质档位，来自 useUiStore quality */
  quality: QualityLevel;
  /** 画布首帧渲染就绪后回调一次（上层用于隐藏加载态） */
  onReady?: () => void;
}

const QUALITY_DPR: Record<QualityLevel, [number, number]> = {
  ultra: [1, 2],
  balanced: [1, 1.5],
  saver: [1, 1],
};

const BASE_CAMERA_POS = [-1.25, 11.1, 13.4] as const;
const BASE_CAMERA_TARGET = [0.15, 0.85, -0.1] as const;
const CAMERA_FOV = 42;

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
 * 战场镜头与自适应视口控制器：
 * - 根据宽高比动态补偿推拉距离，保证桌面宽屏与移动竖/横屏均完整框入双方 3×3 九宫格
 * - 响应暴击与绝技产生的轻量 Trauma Shake，并在毫秒内阻尼收敛归零
 */
function BattleCameraController({ traumaRef }: { traumaRef: MutableRefObject<number> }) {
  const { camera, size } = useThree();

  useLayoutEffect(() => {
    const aspect = size.width / Math.max(1, size.height);
    const distanceScale = aspect < 1.48 ? Math.min(1.85, 1.48 / Math.max(0.62, aspect)) : 1.0;
    camera.position.set(
      BASE_CAMERA_POS[0] * distanceScale,
      BASE_CAMERA_POS[1] * distanceScale,
      BASE_CAMERA_POS[2] * distanceScale,
    );
    camera.lookAt(BASE_CAMERA_TARGET[0], BASE_CAMERA_TARGET[1], BASE_CAMERA_TARGET[2]);
  }, [camera, size.width, size.height]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const aspect = size.width / Math.max(1, size.height);
    const distanceScale = aspect < 1.48 ? Math.min(1.85, 1.48 / Math.max(0.62, aspect)) : 1.0;

    let shakeX = 0;
    let shakeY = 0;
    if (traumaRef.current > 0.002) {
      const power = traumaRef.current;
      const seed = state.clock.elapsedTime * 52;
      shakeX = Math.sin(seed * 1.7) * power;
      shakeY = Math.cos(seed * 2.3) * power * 0.75;
      traumaRef.current = Math.max(0, power - dt * 1.35);
    } else {
      traumaRef.current = 0;
    }

    camera.position.set(
      BASE_CAMERA_POS[0] * distanceScale + shakeX,
      BASE_CAMERA_POS[1] * distanceScale + shakeY,
      BASE_CAMERA_POS[2] * distanceScale,
    );
    camera.lookAt(BASE_CAMERA_TARGET[0], BASE_CAMERA_TARGET[1], BASE_CAMERA_TARGET[2]);
  });

  return null;
}

/**
 * 首帧渲染完成后触发一次 onReady 回调。
 */
function FirstFrameNotifier({ onReady }: { onReady?: () => void }) {
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;
  const firedRef = useRef(false);

  useFrame(() => {
    if (firedRef.current) return;
    firedRef.current = true;
    onReadyRef.current?.();
  });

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
export function BattleStage({
  report,
  templateByUnitId,
  actionIndex,
  quality,
  onReady,
}: BattleStageProps): ReactElement {
  const timeline = useMemo(() => buildBattlePlaybackTimeline(report), [report]);
  const snapshot = useMemo(
    () => getSnapshotForActionIndex(timeline, actionIndex),
    [timeline, actionIndex],
  );
  const playbackInfo = useMemo(
    () => getActionPlaybackInfo(timeline, actionIndex),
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

  const unitPositions = useMemo(() => {
    const map: Record<string, readonly [number, number, number]> = {};
    for (const unit of report.finalUnits) {
      map[unit.id] = slotToBattleWorldPosition(unit.side, unit.slot);
    }
    return map;
  }, [report.finalUnits]);

  const clockRef = useRef<PlaybackClockState>({
    actionIndex: -1,
    triggerToken: 0,
    age: 0,
    activeAction: null,
    unitPositions: {},
  });
  const traumaRef = useRef(0);

  useEffect(() => {
    clockRef.current.actionIndex = actionIndex;
    clockRef.current.triggerToken += 1;
    clockRef.current.age = 0;
    clockRef.current.activeAction = playbackInfo.action;
    clockRef.current.unitPositions = unitPositions;
  }, [report, actionIndex, playbackInfo.action, unitPositions]);

  const occupiedSlots = useMemo(() => {
    const set = new Set<string>();
    for (const unit of Object.values(snapshot.unitsById)) {
      if (unit.alive) set.add(`${unit.side}:${unit.slot}`);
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
      if (actorUnit) aKey = `${actorUnit.side}:${actorUnit.slot}`;
      for (const tid of act.targetIds) {
        tIds.add(tid);
        const tUnit = snapshot.unitsById[tid];
        if (tUnit) tKeys.add(`${tUnit.side}:${tUnit.slot}`);
      }
      for (const ev of act.events) {
        if ('targetId' in ev) {
          tIds.add(ev.targetId);
          const tUnit = snapshot.unitsById[ev.targetId];
          if (tUnit) tKeys.add(`${tUnit.side}:${tUnit.slot}`);
        }
      }
    }
    return { actingKey: aKey, targetedKeys: tKeys, targetedIdSet: tIds };
  }, [playbackInfo.action, snapshot.unitsById]);

  const handleCreated = useCallback((state: RootState) => {
    // 战场采用「顶点色卡通渲染 + 加法透明光效」的轻量前向管线：
    // 不使用实时阴影贴图与后期合成（每帧 DrawCall 预算 < 80），明暗层次由材质与假底座阴影承担。
    state.gl.toneMapping = ACESFilmicToneMapping;
    state.gl.toneMappingExposure = 1.04;
  }, []);

  const orderedUnits = useMemo(() => {
    return report.finalUnits
      .map((meta) => snapshot.unitsById[meta.id])
      .filter((u): u is NonNullable<typeof u> => u !== undefined);
  }, [report.finalUnits, snapshot.unitsById]);

  return (
    <div
      className="absolute inset-0 overflow-hidden bg-[#111c36]"
      data-battle-round={playbackInfo.round}
      data-battle-phase={playbackInfo.phase}
    >
      <Canvas
        className="h-full w-full"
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
        <FirstFrameNotifier onReady={onReady} />
        <ActionClockDriver clockRef={clockRef} />
        <BattleCameraController traumaRef={traumaRef} />

        <color attach="background" args={['#14233f']} />
        <fog attach="fog" args={['#384e73', 28, 92]} />

        <BattleArena
          quality={quality}
          geometries={sharedGeometries}
          occupiedSlots={occupiedSlots}
          actingKey={actingKey}
          targetedKeys={targetedKeys}
        />

        <instancedMesh
          ref={auraMeshRef}
          args={[sharedGeometries.unitPedestalRing, auraMaterial, Math.max(1, orderedUnits.length)]}
          frustumCulled={false}
          renderOrder={2}
          dispose={null}
        />

        <group name="battle-units">
          {orderedUnits.map((unit, unitIndex) => {
            const templateId = templateByUnitId[unit.id] || 'hero_main';
            const isActing = playbackInfo.action?.actorId === unit.id;
            const isTargeted = targetedIdSet.has(unit.id);
            return (
              <BattleUnitNode
                key={unit.id}
                unit={unit}
                templateId={templateId}
                geometries={sharedGeometries}
                textureManager={textureManager}
                clockRef={clockRef}
                isActing={isActing}
                isTargeted={isTargeted}
                auraMeshRef={auraMeshRef}
                unitIndex={unitIndex}
              />
            );
          })}
        </group>

        <BattleVfxLayer
          clockRef={clockRef}
          templateByUnitId={templateByUnitId}
          traumaRef={traumaRef}
        />

      </Canvas>
    </div>
  );
}

export default BattleStage;
