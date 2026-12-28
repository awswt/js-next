import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import {
  AdditiveBlending,
  AnimationMixer,
  Color,
  FrontSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  type InstancedMesh,
} from 'three';
import type { BuildingState, BuildingType } from '@js/shared';
import { disposeObject3D } from '../../assets/asset-registry';
import {
  createBuildingModel,
  getSharedProceduralMaterials,
} from '../../assets/procedural-meshes';
import { useUiStore } from '../../stores/ui-store';
import { isDragGestureActive } from './CameraRig';
import { registerBubbleAnchor, unregisterBubbleAnchor } from './bubble-registry';
import { getSharedHitResources } from './capital-batch';
import { loadNormalizedCapitalGlb, type NormalizedCapitalGlb } from './creature-glb-cache';
import { BUILDING_LAYOUT, GROUND_Y } from './layout';

export interface BuildingNodeProps {
  building: BuildingState;
  /** 岛面 XZ 坐标（与 layout.BUILDING_LAYOUT 对齐） */
  position: readonly [number, number];
  /** 地面高度，默认 GROUND_Y（0.5） */
  groundY?: number;
  /** 是否在节点内单独渲染地面光环（CapitalScene 默认交由 BuildingRingsLayer 合批） */
  showRing?: boolean;
}

interface BuildingGlbSpec {
  path: string;
  targetSize: number;
  fitAxis: 'footprint' | 'height' | 'max';
  rotationY: number;
  ringRadius: number;
  /** 铭牌额外微调高度 */
  labelOffsetY?: number;
  /** 是否参与主光阴影（大面数建筑关闭以守住单场景 DrawCall 预算） */
  castShadow?: boolean;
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
    castShadow: false,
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
export function BuildingNode({
  building,
  position,
  groundY = GROUND_Y,
  showRing = true,
}: BuildingNodeProps) {
  const buildingType = building.buildingType;
  const spec = BUILDING_GLB_SPECS[buildingType];
  const fallbackModel = useMemo(() => createBuildingModel(buildingType), [buildingType]);
  const materials = useMemo(() => getSharedProceduralMaterials(), []);
  const hitResources = useMemo(() => getSharedHitResources(), []);

  const [glbAsset, setGlbAsset] = useState<NormalizedCapitalGlb | null>(null);
  const mixerRef = useRef<AnimationMixer | null>(null);

  useEffect(() => {
    let cancelled = false;
    let mounted: NormalizedCapitalGlb | null = null;
    setGlbAsset(null);
    void loadNormalizedCapitalGlb(spec.path, {
      targetSize: spec.targetSize,
      fitAxis: spec.fitAxis,
      groundY: true,
      castShadow: spec.castShadow !== false,
      receiveShadow: true,
      activeAnimationPattern: /idle|bell|drum/i,
    }).then((loaded) => {
      if (!loaded) return;
      if (cancelled) {
        disposeObject3D(loaded.root);
        return;
      }
      // 播放建筑自带环境动画（如城楼钟鼓摆动、铁匠工坊待机）
      const idleClip =
        loaded.animations.find((clip) => /idle|bell|drum/i.test(clip.name)) ?? null;
      if (idleClip) {
        const mixer = new AnimationMixer(loaded.root);
        mixer.clipAction(idleClip).play();
        mixerRef.current = mixer;
      }
      mounted = loaded;
      setGlbAsset(loaded);
    });
    return () => {
      cancelled = true;
      if (mixerRef.current) {
        mixerRef.current.stopAllAction();
        mixerRef.current.uncacheRoot(mixerRef.current.getRoot());
        mixerRef.current = null;
      }
      if (mounted) {
        disposeObject3D(mounted.root);
        mounted = null;
      }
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
    if (!showRing) return;
    const ring = ringRef.current;
    if (!ring) return;
    const t = state.clock.elapsedTime;
    ring.rotation.z += delta * (selected ? 0.65 : 0.2);
    const wave = Math.sin(t * 3.1);
    const scale = ringRadius * (selected ? 1 + wave * 0.055 : 1);
    ring.scale.set(scale, scale, 1);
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
          <mesh geometry={fallbackModel.base} material={materials.base} castShadow receiveShadow dispose={null} />
          <mesh geometry={fallbackModel.glow} material={materials.glow} dispose={null} />
        </>
      )}

      {/* 手机端大热区隐形点击柱（material.visible=false 跳过渲染，零 DrawCall 且保留射线命中） */}
      <mesh
        position={[0, hitHeight * 0.5, 0]}
        scale={[hitRadius, hitHeight, hitRadius]}
        geometry={hitResources.cylinderGeo}
        material={hitResources.hitMat}
        dispose={null}
      />

      {/* 单节点预览用地面光环（主城全局渲染时交由 BuildingRingsLayer 合批） */}
      {showRing ? (
        <mesh
          ref={ringRef}
          position={[0, 0.06, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          scale={[ringRadius, ringRadius, 1]}
          geometry={hitResources.ringGeo}
          renderOrder={2}
          dispose={null}
        >
          <meshBasicMaterial
            ref={ringMatRef}
            color={RING_COLOR}
            transparent
            opacity={0.24}
            blending={AdditiveBlending}
            depthWrite={false}
            side={FrontSide}
            toneMapped={false}
            fog={false}
          />
        </mesh>
      ) : null}
    </group>
  );
}

/**
 * 全主城建筑地面边界环合批层：将 6 座建筑的淡金地面环合并为 1 个 InstancedMesh（1 DrawCall）。
 * 利用 AdditiveBlending 下 instanceColor * alpha 与透明不透明度等价的特性实现逐建筑选中脉动高亮。
 */
export function BuildingRingsLayer({
  buildings,
  groundY = GROUND_Y,
}: {
  buildings: readonly BuildingState[];
  groundY?: number;
}) {
  const meshRef = useRef<InstancedMesh | null>(null);
  const hitResources = useMemo(() => getSharedHitResources(), []);
  const ringMat = useMemo(
    () =>
      new MeshBasicMaterial({
        color: '#ffffff',
        transparent: true,
        opacity: 1,
        blending: AdditiveBlending,
        depthWrite: false,
        side: FrontSide,
        toneMapped: false,
        fog: false,
      }),
    [],
  );
  const dummy = useMemo(() => new Object3D(), []);
  const baseColor = useMemo(() => new Color(RING_COLOR), []);
  const scratchColor = useMemo(() => new Color(), []);
  const rotZRef = useRef<number[]>([]);

  const selectedBuildingType = useUiStore((state) => {
    for (let i = state.modalStack.length - 1; i >= 0; i -= 1) {
      const entry = state.modalStack[i];
      if (entry?.type === 'building') return entry.buildingType;
    }
    return null;
  });

  useLayoutEffect(() => {
    const mesh = meshRef.current;
    if (!mesh || buildings.length === 0) return;
    rotZRef.current = buildings.map(() => 0);
    buildings.forEach((b, i) => {
      const pos = BUILDING_LAYOUT[b.buildingType];
      const spec = BUILDING_GLB_SPECS[b.buildingType];
      const isSelected = b.buildingType === selectedBuildingType;
      dummy.position.set(pos[0], groundY + 0.06, pos[1]);
      dummy.rotation.set(-Math.PI / 2, 0, rotZRef.current[i] ?? 0);
      dummy.scale.set(spec.ringRadius, spec.ringRadius, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      scratchColor.copy(baseColor).multiplyScalar(isSelected ? 0.72 : 0.24);
      mesh.setColorAt(i, scratchColor);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [buildings, groundY, selectedBuildingType, dummy, baseColor, scratchColor]);

  useEffect(() => {
    return () => {
      ringMat.dispose();
    };
  }, [ringMat]);

  useFrame((state, delta) => {
    const mesh = meshRef.current;
    if (!mesh || buildings.length === 0) return;
    const t = state.clock.elapsedTime;
    const wave = Math.sin(t * 3.1);
    for (let i = 0; i < buildings.length; i += 1) {
      const b = buildings[i]!;
      const pos = BUILDING_LAYOUT[b.buildingType];
      const spec = BUILDING_GLB_SPECS[b.buildingType];
      const isSelected = b.buildingType === selectedBuildingType;
      const nextRot = (rotZRef.current[i] ?? 0) + delta * (isSelected ? 0.65 : 0.2);
      rotZRef.current[i] = nextRot;
      const scale = spec.ringRadius * (isSelected ? 1 + wave * 0.055 : 1);
      dummy.position.set(pos[0], groundY + 0.06, pos[1]);
      dummy.rotation.set(-Math.PI / 2, 0, nextRot);
      dummy.scale.set(scale, scale, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      scratchColor.copy(baseColor).multiplyScalar(isSelected ? 0.72 + wave * 0.22 : 0.24);
      mesh.setColorAt(i, scratchColor);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  });

  if (buildings.length === 0) return null;

  return (
    <instancedMesh
      key={buildings.length}
      ref={meshRef}
      name="building-rings-instanced"
      args={[hitResources.ringGeo, ringMat, buildings.length]}
      renderOrder={2}
      frustumCulled={false}
      dispose={null}
    />
  );
}

export default BuildingNode;
