import { useEffect, useMemo, useRef } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { AdditiveBlending, DoubleSide, Group, Mesh, MeshBasicMaterial } from 'three';
import type { BuildingState, BuildingType } from '@js/shared';
import {
  createBuildingModel,
  createProceduralMaterials,
  type ProceduralMaterials,
} from '../../assets/procedural-meshes';
import { useUiStore } from '../../stores/ui-store';
import { isDragGestureActive } from './CameraRig';
import { registerBubbleAnchor, unregisterBubbleAnchor } from './bubble-registry';
import { GROUND_Y } from './layout';

export interface BuildingNodeProps {
  building: BuildingState;
  /** 岛面 XZ 坐标（与 layout.BUILDING_LAYOUT 对齐） */
  position: readonly [number, number];
  /** 地面高度，默认 GROUND_Y（0.5） */
  groundY?: number;
}

/** 各建筑选中光环半径（略大于建筑基座，贴合岛面） */
const RING_RADIUS: Record<BuildingType, number> = {
  MAIN_HALL: 2.75,
  BARRACKS: 2.15,
  BANK: 2.0,
  SPIRIT_SPRING: 2.15,
  FORGE: 1.95,
  RECRUIT_HALL: 2.2,
};

const RING_COLOR = '#ffd27a';

/**
 * 单个建筑 3D 节点：复用 procedural-meshes 的共享几何体，仅自建材质并负责自身材质的释放。
 * - 点击打开建筑面板；选中时地面出现旋转脉动的加色光环
 * - 只负责 3D 部分；名称/等级/倒计时/收菜按钮等 DOM 气泡由 world-bubbles 的 WorldBubbleLayer 渲染，
 *   本节点只注册气泡锚点的世界坐标（见 bubble-registry）
 */
export function BuildingNode({ building, position, groundY = GROUND_Y }: BuildingNodeProps) {
  const buildingType = building.buildingType;
  const model = useMemo(() => createBuildingModel(buildingType), [buildingType]);

  // 材质由节点自建（StrictMode 安全：useRef 惰性创建，卸载后延迟释放，重挂载则取消）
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

  const selected = useUiStore((state) =>
    state.modalStack.some((entry) => entry.type === 'building' && entry.buildingType === buildingType),
  );

  const ringRef = useRef<Mesh>(null);
  const ringMatRef = useRef<MeshBasicMaterial>(null);
  const groupRef = useRef<Group>(null);

  // 模型包围盒高度（共享几何体已在构建时 computeBoundingBox），用于放置气泡
  const modelHeight = useMemo(() => {
    const baseTop = model.base.boundingBox?.max.y ?? 3;
    const glowTop = model.glow.boundingBox?.max.y ?? 0;
    return Math.max(baseTop, glowTop);
  }, [model]);

  const labelY = modelHeight + 0.55;
  const bubbleId = `building:${buildingType}`;

  // 把气泡锚点的世界坐标交给注册表（DOM 气泡由 BubbleProjector 每帧投影定位）
  useEffect(() => {
    registerBubbleAnchor(bubbleId, [position[0], groundY + labelY, position[1]]);
    return () => unregisterBubbleAnchor(bubbleId);
  }, [bubbleId, position, groundY, labelY]);

  const ringRadius = RING_RADIUS[buildingType];

  useFrame((state, delta) => {
    const ring = ringRef.current;
    if (!ring || !ring.visible) return;
    const t = state.clock.elapsedTime;
    ring.rotation.z += delta * 0.55;
    const wave = Math.sin(t * 3.1);
    ring.scale.setScalar(1 + wave * 0.055);
    const material = ringMatRef.current;
    if (material) material.opacity = 0.62 + wave * 0.24;
  });

  const handleClick = (event: ThreeEvent<MouseEvent>): void => {
    if (event.delta > 8 || isDragGestureActive()) return;
    event.stopPropagation();
    useUiStore.getState().openModal({ type: 'building', buildingType });
  };

  return (
    <group
      ref={groupRef}
      position={[position[0], groundY, position[1]]}
      onClick={handleClick}
      name={`building-${buildingType}`}
    >
      <mesh geometry={model.base} material={materials.base} castShadow receiveShadow />
      <mesh geometry={model.glow} material={materials.glow} />

      {/* 选中光环：地面加色发光环，仅在建筑面板打开时显示 */}
      <mesh
        ref={ringRef}
        visible={selected}
        position={[0, 0.055, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        renderOrder={2}
      >
        <ringGeometry args={[ringRadius - 0.17, ringRadius, 64]} />
        <meshBasicMaterial
          ref={ringMatRef}
          color={RING_COLOR}
          transparent
          opacity={0.8}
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
