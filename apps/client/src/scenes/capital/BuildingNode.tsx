import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import {
  AdditiveBlending,
  AnimationMixer,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
} from 'three';
import type { BuildingState, BuildingType } from '@js/shared';
import {
  createBuildingModel,
  createProceduralMaterials,
  type ProceduralMaterials,
} from '../../assets/procedural-meshes';
import { useUiStore } from '../../stores/ui-store';
import { isDragGestureActive } from './CameraRig';
import { registerBubbleAnchor, unregisterBubbleAnchor } from './bubble-registry';
import { loadNormalizedCapitalGlb, type NormalizedCapitalGlb } from './creature-glb-cache';
import { GROUND_Y } from './layout';

export interface BuildingNodeProps {
  building: BuildingState;
  /** 岛面 XZ 坐标（与 layout.BUILDING_LAYOUT 对齐） */
  position: readonly [number, number];
  /** 地面高度，默认 GROUND_Y（0.5） */
  groundY?: number;
}

interface BuildingGlbSpec {
  path: string;
  targetSize: number;
  fitAxis: 'footprint' | 'height' | 'max';
  rotationY: number;
  ringRadius: number;
  /** 铭牌额外微调高度 */
  labelOffsetY?: number;
}

/** 六大仙境建筑对应的真实东方 3D GLB 模型配置（按岛面构图统一比例与朝向） */
const BUILDING_GLB_SPECS: Record<BuildingType, BuildingGlbSpec> = {
  MAIN_HALL: {
    path: 'models/capital/main_hall.glb',
    targetSize: 6.4,
    fitAxis: 'footprint',
    rotationY: 0,
    ringRadius: 3.15,
    labelOffsetY: 0.45,
  },
  BARRACKS: {
    path: 'models/capital/barracks.glb',
    targetSize: 4.1,
    fitAxis: 'footprint',
    rotationY: 0.42,
    ringRadius: 2.2,
    labelOffsetY: 0.4,
  },
  BANK: {
    path: 'models/capital/bank.glb',
    targetSize: 3.9,
    fitAxis: 'footprint',
    rotationY: -0.45,
    ringRadius: 2.1,
    labelOffsetY: 0.4,
  },
  SPIRIT_SPRING: {
    path: 'models/capital/spirit_spring.glb',
    targetSize: 4.0,
    fitAxis: 'footprint',
    rotationY: 0.35,
    ringRadius: 2.25,
    labelOffsetY: 0.4,
  },
  FORGE: {
    path: 'models/capital/forge.glb',
    targetSize: 4.1,
    fitAxis: 'footprint',
    rotationY: -0.58,
    ringRadius: 2.15,
    labelOffsetY: 0.4,
  },
  RECRUIT_HALL: {
    path: 'models/capital/recruit_hall.glb',
    targetSize: 5.4,
    fitAxis: 'footprint',
    rotationY: -0.45,
    ringRadius: 2.45,
    labelOffsetY: 0.45,
  },
};

const RING_COLOR = '#ffd27a';

/**
 * 单个主城仙境建筑 3D 节点：
 * - 优先异步加载真实东方仙境 .glb 模型（居中贴地自适应缩放 + 内置环境动画）
 * - 加载瞬间平滑显示程序化占位，杜绝空白闪烁
 * - 外层包裹大热区隐形点击柱 + 常驻淡金范围环，手机触屏精准好点
 */
export function BuildingNode({ building, position, groundY = GROUND_Y }: BuildingNodeProps) {
  const buildingType = building.buildingType;
  const spec = BUILDING_GLB_SPECS[buildingType];
  const fallbackModel = useMemo(() => createBuildingModel(buildingType), [buildingType]);

  const materialsRef = useRef<ProceduralMaterials | null>(null);
  if (materialsRef.current === null) {
    materialsRef.current = createProceduralMaterials();
  }
  const materials = materialsRef.current;
  const aliveRef = useRef(true);

  useEffect(() => {
    aliveRef.current = true;
    const owned = materials;
    return () => {
      aliveRef.current = false;
      window.setTimeout(() => {
        if (aliveRef.current) return;
        owned.base.dispose();
        owned.glow.dispose();
      }, 0);
    };
  }, [materials]);

  const [glbAsset, setGlbAsset] = useState<NormalizedCapitalGlb | null>(null);
  const mixerRef = useRef<AnimationMixer | null>(null);

  useEffect(() => {
    let cancelled = false;
    void loadNormalizedCapitalGlb(spec.path, {
      targetSize: spec.targetSize,
      fitAxis: spec.fitAxis,
      groundY: true,
      castShadow: true,
      receiveShadow: true,
    }).then((loaded) => {
      if (cancelled || !loaded) return;
      // 播放建筑自带环境动画（如城楼钟鼓摆动、铁匠工坊待机）
      const idleClip =
        loaded.animations.find((clip) => /idle|bell|drum/i.test(clip.name)) ?? null;
      if (idleClip) {
        const mixer = new AnimationMixer(loaded.root);
        mixer.clipAction(idleClip).play();
        mixerRef.current = mixer;
      }
      setGlbAsset(loaded);
    });
    return () => {
      cancelled = true;
      mixerRef.current?.stopAllAction();
      mixerRef.current = null;
    };
  }, [spec.path, spec.targetSize, spec.fitAxis]);

  const selected = useUiStore((state) =>
    state.modalStack.some((entry) => entry.type === 'building' && entry.buildingType === buildingType),
  );

  const ringRef = useRef<Mesh>(null);
  const ringMatRef = useRef<MeshBasicMaterial>(null);
  const groupRef = useRef<Group>(null);

  const fallbackHeight = useMemo(() => {
    const baseTop = fallbackModel.base.boundingBox?.max.y ?? 3;
    const glowTop = fallbackModel.glow.boundingBox?.max.y ?? 0;
    return Math.max(baseTop, glowTop);
  }, [fallbackModel]);

  const effectiveHeight = glbAsset ? Math.max(2.6, glbAsset.height) : fallbackHeight;
  const labelY = effectiveHeight + (spec.labelOffsetY ?? 0.45);
  const bubbleId = `building:${buildingType}`;

  useEffect(() => {
    registerBubbleAnchor(bubbleId, [position[0], groundY + labelY, position[1]]);
    return () => unregisterBubbleAnchor(bubbleId);
  }, [bubbleId, position, groundY, labelY]);

  const ringRadius = spec.ringRadius;

  useFrame((state, delta) => {
    mixerRef.current?.update(Math.min(delta, 0.05));
    const ring = ringRef.current;
    if (!ring) return;
    const t = state.clock.elapsedTime;
    ring.rotation.z += delta * (selected ? 0.65 : 0.2);
    const wave = Math.sin(t * 3.1);
    ring.scale.setScalar(selected ? 1 + wave * 0.055 : 1);
    const material = ringMatRef.current;
    if (material) material.opacity = selected ? 0.72 + wave * 0.22 : 0.24;
  });

  const handleClick = (event: ThreeEvent<MouseEvent>): void => {
    if (event.delta > 8 || isDragGestureActive()) return;
    event.stopPropagation();
    useUiStore.getState().openModal({ type: 'building', buildingType });
  };

  const hitHeight = Math.max(3.6, effectiveHeight + 0.8);
  const hitRadius = ringRadius * 1.08;

  return (
    <group
      ref={groupRef}
      position={[position[0], groundY, position[1]]}
      onClick={handleClick}
      name={`building-${buildingType}`}
    >
      {glbAsset ? (
        <group rotation={[0, spec.rotationY, 0]}>
          <primitive object={glbAsset.root} />
        </group>
      ) : (
        <>
          <mesh geometry={fallbackModel.base} material={materials.base} castShadow receiveShadow />
          <mesh geometry={fallbackModel.glow} material={materials.glow} />
        </>
      )}

      {/* 手机端大热区隐形点击柱 */}
      <mesh position={[0, hitHeight * 0.5, 0]}>
        <cylinderGeometry args={[hitRadius, hitRadius, hitHeight, 12]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>

      {/* 常驻淡金地面边界环，选中时高亮脉动 */}
      <mesh
        ref={ringRef}
        position={[0, 0.06, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        renderOrder={2}
      >
        <ringGeometry args={[ringRadius - 0.16, ringRadius, 64]} />
        <meshBasicMaterial
          ref={ringMatRef}
          color={RING_COLOR}
          transparent
          opacity={0.24}
          blending={AdditiveBlending}
          depthWrite={false}
          side={DoubleSide}
          toneMapped={false}
          fog={false}
        />
      </mesh>
    </group>
  );
}

export default BuildingNode;
