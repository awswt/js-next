import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, type MutableRefObject, type ReactElement } from 'react';
import { Canvas, useFrame, useThree, type GLProps, type RootState } from '@react-three/fiber';
import { Bloom, EffectComposer } from '@react-three/postprocessing';
import {
  ACESFilmicToneMapping,
  AdditiveBlending,
  DoubleSide,
  InstancedMesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Vector3,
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
import { BattleTelegraphLayer } from './vfx/BattleTelegraphLayer';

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

const BASE_CAMERA_POS = [-0.35, 9.7, 12.6] as const;
const BASE_CAMERA_TARGET = [0.0, 0.95, -0.1] as const;
const CAMERA_FOV = 41;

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
 * 战场动态电影运镜控制器：
 * - 低俯角英雄构图 + 自适应宽高比框入双方九宫格；
 * - 绝技释放时蓄力推近特写施法者、爆发期猛然拉回俯瞰全景并叠加 FOV Punch + Trauma 震屏；
 * - 普攻命中时叠加轻度推镜与冲击震屏，彻底告别僵硬定机位。
 */
function BattleCameraController({
  traumaRef,
  clockRef,
}: {
  traumaRef: MutableRefObject<number>;
  clockRef: MutableRefObject<PlaybackClockState>;
}) {
  const { camera, size } = useThree();
  const smoothPos = useMemo(() => new Vector3(BASE_CAMERA_POS[0], BASE_CAMERA_POS[1], BASE_CAMERA_POS[2]), []);
  const smoothTarget = useMemo(() => new Vector3(BASE_CAMERA_TARGET[0], BASE_CAMERA_TARGET[1], BASE_CAMERA_TARGET[2]), []);
  const desiredPos = useMemo(() => new Vector3(), []);
  const desiredTarget = useMemo(() => new Vector3(), []);

  useLayoutEffect(() => {
    const aspect = size.width / Math.max(1, size.height);
    const distanceScale = aspect < 1.55 ? Math.min(1.65, 1.55 / Math.max(0.68, aspect)) : 1.0;
    smoothPos.set(
      BASE_CAMERA_POS[0] * distanceScale,
      BASE_CAMERA_POS[1] * distanceScale,
      BASE_CAMERA_POS[2] * distanceScale,
    );
    smoothTarget.set(BASE_CAMERA_TARGET[0], BASE_CAMERA_TARGET[1], BASE_CAMERA_TARGET[2]);
    camera.position.copy(smoothPos);
    camera.lookAt(smoothTarget);
  }, [camera, size.width, size.height, smoothPos, smoothTarget]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const aspect = size.width / Math.max(1, size.height);
    const distanceScale = aspect < 1.55 ? Math.min(1.65, 1.55 / Math.max(0.68, aspect)) : 1.0;

    let shakeX = 0;
    let shakeY = 0;
    let fovPunch = 0;
    if (traumaRef.current > 0.002) {
      const power = traumaRef.current;
      const seed = state.clock.elapsedTime * 58;
      shakeX = Math.sin(seed * 1.7) * power * 0.85;
      shakeY = Math.cos(seed * 2.3) * power * 0.68;
      fovPunch = power * 4.5;
      traumaRef.current = Math.max(0, power - dt * 1.45);
    } else {
      traumaRef.current = 0;
    }

    const clock = clockRef.current;
    const action = clock.activeAction;
    const age = clock.age;

    desiredPos.set(
      BASE_CAMERA_POS[0] * distanceScale,
      BASE_CAMERA_POS[1] * distanceScale,
      BASE_CAMERA_POS[2] * distanceScale,
    );
    desiredTarget.set(BASE_CAMERA_TARGET[0], BASE_CAMERA_TARGET[1], BASE_CAMERA_TARGET[2]);

    if (action && action.actionType === 'ULTIMATE_SKILL') {
      const actorPos = clock.unitPositions[action.actorId];
      if (actorPos && age < 0.34) {
        desiredPos.set(
          actorPos[0] * 0.52,
          (BASE_CAMERA_POS[1] - 2.1) * distanceScale,
          (BASE_CAMERA_POS[2] - 2.8) * distanceScale,
        );
        desiredTarget.set(actorPos[0] * 0.55, 1.55, actorPos[2] * 0.4);
        fovPunch -= 3.2;
      } else if (age < 0.72) {
        desiredPos.set(
          BASE_CAMERA_POS[0] * distanceScale,
          (BASE_CAMERA_POS[1] + 0.5) * distanceScale,
          (BASE_CAMERA_POS[2] + 0.6) * distanceScale,
        );
        fovPunch += 2.2;
      }
    } else if (action && action.actionType === 'NORMAL_ATTACK' && age < 0.42) {
      const firstTarget = action.targetIds[0] ? clock.unitPositions[action.targetIds[0]] : undefined;
      if (firstTarget) {
        desiredPos.x += firstTarget[0] * 0.12;
        desiredPos.z -= 0.55;
        desiredTarget.x += firstTarget[0] * 0.14;
      }
    }

    const followSpeed = Math.min(1, dt * 7.5);
    smoothPos.lerp(desiredPos, followSpeed);
    smoothTarget.lerp(desiredTarget, followSpeed);

    camera.position.set(smoothPos.x + shakeX, smoothPos.y + shakeY, smoothPos.z);
    camera.lookAt(smoothTarget);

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
        <BattleCameraController traumaRef={traumaRef} clockRef={clockRef} />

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

        <BattleTelegraphLayer clockRef={clockRef} />
        <BattleVfxLayer
          clockRef={clockRef}
          templateByUnitId={templateByUnitId}
          traumaRef={traumaRef}
        />

        {quality !== 'saver' ? (
          <EffectComposer multisampling={0}>
            <Bloom
              mipmapBlur
              luminanceThreshold={1.15}
              intensity={quality === 'ultra' ? 0.36 : 0.26}
              radius={0.34}
            />
          </EffectComposer>
        ) : null}

      </Canvas>
    </div>
  );
}

export default BattleStage;
