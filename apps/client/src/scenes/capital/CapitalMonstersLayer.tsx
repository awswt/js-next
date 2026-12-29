/**
 * Wave 6C · T6C-3 主城清剿怪物 3D 标记层。
 *
 * - 数据完全来自服务端 `GET /capital/monsters`（由 CapitalScene 注入），本层不计算任何数值；
 * - 每只存活/已击败怪物在原表坐标（position.x / position.z）落一个灵兽 GLB（按 modelName+id 确定性轮换外观）；
 * - 地面光环与气泡锚点走既有 capital-batch 共享资源与 bubble-registry，帧循环仅改 ref/材质，不 setState；
 * - 点击模型/命中球仅触发 onSelect 回调（打开怪物面板），战斗与奖励仍由服务端权威结算。
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import {
  AdditiveBlending,
  AnimationMixer,
  FrontSide,
  type Group,
  MeshBasicMaterial,
  type Mesh,
  type Material,
  type Object3D,
  RingGeometry,
} from 'three';
import type { CapitalMonster } from '@js/shared';
import { createEventModel, getSharedProceduralMaterials } from '../../assets/procedural-meshes';
import { isDragGestureActive } from './CameraRig';
import {
  disposeBeastRuntimeResources,
  pickBeastForEvent,
  stabilizeBeastMaterials,
} from './beast-roster';
import { registerBubbleAnchor, unregisterBubbleAnchor } from './bubble-registry';
import { getSharedHitResources } from './capital-batch';
import { computeEventOverlayMetrics, resolveLoadedBeastHeight } from './city-event-metrics';
import { loadNormalizedCapitalGlb } from './creature-glb-cache';
import { GROUND_Y } from './layout';

/** 共享地面光环几何体（与 CityEventNode 同策略：几何体模块级共享，材质逐节点自建并释放） */
const SHARED_MONSTER_RING_GEO = new RingGeometry(0.72, 1.08, 44);

const FALLBACK_MONSTER_HEIGHT = 2.4;

export interface CapitalMonstersLayerProps {
  /** 本人主城怪物实例（含 active / defeated / cleared 状态） */
  monsters: readonly CapitalMonster[];
  /** 点击怪物模型或气泡入口时回调（通常用于打开怪物面板） */
  onSelect?: (monster: CapitalMonster) => void;
}

interface LoadedBeast {
  root: Object3D;
  height: number;
}

interface CapitalMonsterNodeProps {
  monster: CapitalMonster;
  onSelect?: (monster: CapitalMonster) => void;
}

function CapitalMonsterNode({ monster, onSelect }: CapitalMonsterNodeProps) {
  const active = monster.status === 'active';
  const ringColor = active ? '#ff6b5c' : '#ffd166';

  const placeholderModel = useMemo(() => createEventModel('BEAST'), []);
  const proceduralMaterials = useMemo(() => getSharedProceduralMaterials(), []);
  const hitResources = useMemo(() => getSharedHitResources(), []);
  const beastVisual = useMemo(
    () => pickBeastForEvent(`capital-monster:${monster.modelName}:${monster.id}`),
    [monster.modelName, monster.id],
  );

  const ringMat = useMemo(
    () =>
      new MeshBasicMaterial({
        color: ringColor,
        transparent: true,
        opacity: active ? 0.72 : 0.42,
        blending: AdditiveBlending,
        depthWrite: false,
        side: FrontSide,
        toneMapped: false,
        fog: false,
      }),
    [ringColor, active],
  );

  // StrictMode 安全：延迟释放，若已重新挂载则取消
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    const material = ringMat;
    return () => {
      aliveRef.current = false;
      window.setTimeout(() => {
        if (aliveRef.current) return;
        material.dispose();
      }, 0);
    };
  }, [ringMat]);

  const floatRef = useRef<Group>(null);
  const ringRef = useRef<Mesh>(null);
  const mixerRef = useRef<AnimationMixer | null>(null);
  const [loadedBeast, setLoadedBeast] = useState<LoadedBeast | null>(null);

  // 加载灵兽 GLB：仅 active 怪物播放待机动画（已击败的怪物静卧等待清剿）
  useEffect(() => {
    let cancelled = false;
    let instanceRoot: Object3D | null = null;
    let instanceMixer: AnimationMixer | null = null;
    let ownedMaterials: readonly Material[] = [];
    setLoadedBeast(null);
    void loadNormalizedCapitalGlb(beastVisual.url, {
      targetSize: beastVisual.targetSize,
      fitAxis: 'footprint',
      groundY: true,
      // 主城 DrawCall 预算：怪物本体不参与主光投影
      castShadow: false,
      receiveShadow: true,
      // 蒙皮网格不可参与静态合批，保留骨骼与材质绑定
      batchStatic: false,
      activeAnimationPattern: beastVisual.idlePattern,
    }).then((loaded) => {
      if (cancelled || !loaded) return;
      ownedMaterials = stabilizeBeastMaterials(loaded.root);
      if (monster.status === 'active') {
        const clip =
          loaded.animations.find((c) => beastVisual.idlePattern.test(c.name)) ??
          loaded.animations[0];
        if (clip) {
          const mixer = new AnimationMixer(loaded.root);
          mixer.clipAction(clip).play();
          instanceMixer = mixer;
          mixerRef.current = mixer;
        }
      }
      instanceRoot = loaded.root;
      setLoadedBeast({
        root: loaded.root,
        height: resolveLoadedBeastHeight(loaded.height, loaded.root),
      });
    });
    return () => {
      cancelled = true;
      disposeBeastRuntimeResources({
        root: instanceRoot,
        mixer: instanceMixer,
        ownedMaterials,
      });
      if (mixerRef.current === instanceMixer) {
        mixerRef.current = null;
      }
    };
  }, [beastVisual, monster.status]);

  const modelHeight = loadedBeast ? loadedBeast.height : FALLBACK_MONSTER_HEIGHT;
  const { bubbleY, hitCenterY, hitRadius } = computeEventOverlayMetrics(modelHeight);
  const bubbleId = `monster:${monster.id}`;

  // 把气泡锚点的世界坐标交给注册表（DOM 气泡由 BubbleProjector 每帧投影定位）
  useEffect(() => {
    if (monster.status === 'cleared') return undefined;
    registerBubbleAnchor(bubbleId, [monster.position.x, GROUND_Y + bubbleY, monster.position.z]);
    return () => unregisterBubbleAnchor(bubbleId);
  }, [bubbleId, monster.status, monster.position.x, monster.position.z, bubbleY]);

  // 帧循环只改 ref / 动画混合器 / 材质透明度，严禁 setState
  useFrame((state, delta) => {
    mixerRef.current?.update(Math.min(delta, 0.05));
    const t = state.clock.elapsedTime;
    const ring = ringRef.current;
    if (ring) {
      ring.rotation.z += delta * (active ? 0.36 : 0.12);
    }
    ringMat.opacity = (active ? 0.68 : 0.4) + Math.sin(t * 2.2 + monster.spawnId) * 0.1;
    if (isDragGestureActive()) return;
    const float = floatRef.current;
    if (float) {
      if (active) {
        float.position.y = Math.sin(t * 1.15 + monster.spawnId) * 0.05;
        float.rotation.y = Math.sin(t * 0.7 + monster.spawnId) * 0.22;
      } else {
        // 已击败：趴地静卧（压扁至 0.8 高度），等待房主清剿
        float.position.y = 0;
        float.rotation.y = 0;
        float.scale.y = 0.8;
      }
    }
  });

  const handleSelect = (clickEvent: ThreeEvent<MouseEvent>): void => {
    if (clickEvent.delta > 8 || isDragGestureActive()) return;
    clickEvent.stopPropagation();
    onSelect?.(monster);
  };

  return (
    <group
      position={[monster.position.x, GROUND_Y, monster.position.z]}
      rotation={[0, monster.rotation.y, 0]}
      name={`capital-monster-${monster.id}`}
    >
      {/* 地面警示光环：存活赤红 / 已击败流金 */}
      <mesh
        ref={ringRef}
        position={[0, 0.07, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        geometry={SHARED_MONSTER_RING_GEO}
        material={ringMat}
        renderOrder={2}
        dispose={null}
      />

      <group ref={floatRef} onClick={handleSelect} name={`capital-monster-model-${monster.id}`}>
        {loadedBeast ? (
          <primitive object={loadedBeast.root} />
        ) : (
          <>
            <mesh
              geometry={placeholderModel.base}
              material={proceduralMaterials.base}
              castShadow={false}
              receiveShadow
              dispose={null}
            />
            <mesh
              geometry={placeholderModel.glow}
              material={proceduralMaterials.glow}
              dispose={null}
            />
          </>
        )}
        {/* 透明放大命中球：不渲染但保留射线命中 */}
        <mesh
          position={[0, hitCenterY, 0]}
          scale={hitRadius}
          geometry={hitResources.sphereGeo}
          material={hitResources.hitMat}
          dispose={null}
        />
      </group>
    </group>
  );
}

/**
 * 主城怪物 3D 标记层：挂在 CapitalScene 的 `<FloatingWorld>` 内。
 * 已清剿的怪物不再渲染（等待下个周期刷新）。
 */
export function CapitalMonstersLayer({ monsters, onSelect }: CapitalMonstersLayerProps) {
  const visible = monsters.filter((monster) => monster.status !== 'cleared');
  if (visible.length === 0) return null;
  return (
    <group name="capital-monsters-layer">
      {visible.map((monster) => (
        <CapitalMonsterNode key={monster.id} monster={monster} onSelect={onSelect} />
      ))}
    </group>
  );
}

export default CapitalMonstersLayer;
